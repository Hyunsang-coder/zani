import { DRIVEN, END, MORPH, NUMBER, OPACITY, TRAVEL } from "./doc.ts";
import type { Condition, Doc, Key, Limb, Motion, Paint, Part, Slot, Text } from "./doc.ts";
import { borrow, far, turn } from "./moves.ts";
import type { Line, Loan } from "./moves.ts";
import { along, bounds, contains, ellipse, flatten, inset, join, limbCurve, measure, parsePath, rect, reflect, shut, subdivide } from "./path.ts";
import type { Contour } from "./path.ts";
import { TICK, sample } from "./player.ts";
import type { Along, Beat, Path, Pose, Problem, Rig, Shape, Source, SourceCondition, SourceDrive, SourceEase, SourcePaint, SourcePart, SourceTap, SourceText, Vec } from "./source.ts";
import { EASES, GAITS, VERBS, lands, numbered, resolveEase } from "./verbs.ts";
import type { Slowing, Stage, Steps } from "./verbs.ts";

export const PROPS = ["x", "y", "rotate", "scaleX", "scaleY", "opacity", "start", "end", "travel", "number", "driven"];
/** What turns a head, before its own morphs. */
const TURNS = ["turnX", "turnY"];
const DEFAULT_FADE = 0.14;
export const JOINTS = 4;
/** How far the end of a hose trails behind its root, in seconds. */
const HOSE_LAG = 0.08;
export const HOSE_JIGGLE = { stiffness: 150, damping: 9, amount: 0.1, limit: 10 };
export const JIGGLE = { stiffness: 180, damping: 9, amount: 0.5, limit: 30 };

/** How far a hose spreads its curl: what it says itself, or for an arm what the style says. */
export const softness = (source: Source, libraries: Record<string, Source>, part: SourcePart): number =>
  part.hose!.soft ?? (/^arm/.test(part.id) ? source.use?.map((u) => libraries[typeof u === "string" ? u : u.from]?.styles?.[source.style!]?.soft).find((v) => v !== undefined) : undefined) ?? 1;

const FIELDS = {
  file: "format name size colors use style axis parts looks rig motions inputs layers drives taps",
  part: "id parent pivot tip offset rotate shape evenOdd fill stroke opacity clip morphs bones limb hose route mirror jiggle text repeat turn depth stiff edge",
  text: "value at size weight font align width lines valign decimals max zero",
  stroke: "color width cap join dash",
  limb: "from to bend slack",
  hose: "path width joints bend soft shoulder",
  route: "path along turn",
  repeat: "times by",
  turn: "ball skull by",
  along: "along span width ends open",
  look: "show pose",
  use: "from only scale",
  jiggle: "stiffness damping amount limit",
  rig: "root body eyes feet shadow",
  motion: "loop alternate duration look lag stagger beats tracks essential needs",
  beat: "do pose at for ease lag stagger part amount height angle distance times before after foot look send",
  layer: "start states on when",
  state: "motion then fade speed on when",
  when: "input is above below rises falls at to",
  input: "value smooth",
  drive: "input move from is to smooth stagger",
};

class Stop extends Error {}

/** The motions that come to a stand, and how the ground does from which moment on. */
export type Slows = Map<string, Slowing & { at: number }>;

/**
 * Turns a source file into the document players read. Every mistake is reported
 * with its place in the file, and `doc` is null if any of them is an error.
 */
export function compile(source: unknown, libraries: Record<string, Source> = {}): { doc: Doc | null; problems: Problem[]; rig: Rig; loans: Map<string, Loan>; slows: Slows } {
  const compiler = new Compiler(source as Source, libraries);
  let doc: Doc | null = null;
  try {
    doc = compiler.run();
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
  }
  const { problems, rig, loans, slows } = compiler;
  return { doc: problems.some((p) => p.level === "error") ? null : doc, problems, rig, loans, slows };
}

interface HoseRig {
  joints: string[];
  /** A bone across its root that stays with the body. */
  shoulder?: string;
  end: string;
  points: Vec[];
  line: (t: number) => Vec;
  /** How much of a curl each joint after the first takes. */
  share: number[];
}

/** Parts that take turns, and which place each has in the row. */
type Row = Map<string, { place: number; of: number }>;

/** How long a part has to wait for its turn. */
function wait(row: Row, part: string, stagger = 0): number {
  const turn = row.get(part.split(":")[0]);
  return !turn ? 0 : stagger < 0 ? -stagger * (turn.of - 1 - turn.place) : stagger * turn.place;
}

/** One property that a name in the file stands for, and what its value is multiplied by. */
interface Move {
  prop: string;
  by: number;
}

/** The names that a text shows the values of. */
const names = (text: Text) => text.words.filter((_, k) => k % 2);

class Compiler {
  problems: Problem[] = [];
  rig: Rig = {};
  private src: Source;
  private libraries: Record<string, Source>;
  private axis = 0;
  private sources: SourcePart[] = [];
  private paths: Path[] = [];
  /** Parts made by mirroring, whose drawings still have to be flipped. */
  private flipped = new Set<number>();
  private hoses = new Map<string, HoseRig>();
  private looks = new Map<string, Map<string, { show: string[]; pose: Pose }>>();
  /** Opacity of the parts that looks take turns showing, for when they are shown. */
  private full = new Map<string, number>();
  loans = new Map<string, Loan>();
  slows: Slows = new Map();
  /** While compiling a borrowed motion: what this character lacks is skipped instead of being a mistake. */
  private loan: Loan | undefined;
  private layerIds: string[] = [];
  private index = new Map<string, number>();
  private parts: Part[] = [];
  private pivots: Vec[] = [];
  private shifts: Vec[] = [];
  private order: number[] = [];
  private limbs: Limb[] = [];
  /** The widths of the strokes that lie under the shapes they are the edges of. */
  private edges = new Map<string, number>();
  private morphNames: string[][] = [];
  private slots: Slot[] = [];

  constructor(src: Source, libraries: Record<string, Source>) {
    this.src = src;
    this.libraries = libraries;
  }

  run(): Doc {
    let { src } = this;
    if (!isObject(src)) this.stop([], "the file must be a JSON object");
    this.fields(src, [], "file");
    if (src.format !== 1) this.error(["format"], 'must be 1, the format version: "format": 1');
    if (typeof src.name !== "string") this.error(["name"], "must be a string");
    if (!isVec(src.size)) this.error(["size"], "must be [width, height]");
    if (!Array.isArray(src.parts) || !src.parts.length) this.stop(["parts"], "must be a non-empty array of parts");
    this.axis = src.axis ?? src.size?.[0] / 2;
    this.collectParts();
    this.collectLooks();
    this.placeParts();
    this.sources.forEach((_, i) => this.buildPart(i));
    this.sources.forEach((part, i) => part.turn && this.turnHead(i, part.turn));
    this.clipParts();
    this.checkRig();
    if (src.use) {
      src.use.forEach((u, i) => typeof u === "string" || this.fields(u, ["use", i], "use"));
      const has = (id: string) => (id.endsWith("#") ? numbered(id, this.index.keys()).length > 0 : id.endsWith("*") ? this.index.has(`${id.slice(0, -1)}L`) || this.index.has(`${id.slice(0, -1)}R`) : this.index.has(id));
      ({ source: src, loans: this.loans } = borrow(src, this.libraries, has, this.stature(), (id) => this.line(id), this.head(), (i, message) => this.stop(["use", i], message)));
      this.src = src;
    }
    if (this.problems.some((p) => p.level === "error")) throw new Stop();

    const eased = new Map<string, number>();
    const plain = Object.entries(src.inputs ?? {}).map(([id, given]) => {
      if (!isObject(given)) return [id, given];
      const { value, smooth } = given as { value: number; smooth: number };
      this.fields(given, ["inputs", id], "input");
      if (typeof value !== "number" || !(smooth > 0)) this.error(["inputs", id], 'takes a number and the seconds to get there, like {"value": 0, "smooth": 1.2}');
      eased.set(id, smooth);
      return [id, value];
    });
    if (eased.size) this.src = src = { ...src, inputs: Object.fromEntries(plain) };

    const motions = Object.entries(src.motions ?? {}).map(([id, m]) => this.motion(id, m));
    const inputs = Object.entries(src.inputs ?? {}).map(([id, value]) => {
      if (!["string", "boolean", "number"].includes(typeof value)) this.error(["inputs", id], 'must be "trigger", true/false, a starting number, or words for a text to show');
      if (value === "trigger") return { id, type: value, value: 0 } as const;
      if (typeof value === "string") {
        if (!this.parts.some((p) => p.text && names(p.text).includes(id))) this.warn(["inputs", id], `is words that no text shows. Put {${id}} in the "value" of one, or write "trigger" if something should happen when it is sent`);
        return { id, type: "text", value: 0, text: value } as const;
      }
      return { id, type: typeof value === "boolean" ? "boolean" : "number", value: Number(value), ...(eased.has(id) && { smooth: eased.get(id) }) } as const;
    });
    this.parts.forEach(({ text }, i) => text && names(text).forEach((name) => {
      const path = [...this.paths[i], "text", "value"];
      if (name !== "number") this.input(name, path, "shown");
    }));
    this.layerIds = this.inOrder(src.layers ?? {});
    const layers = this.layerIds.map((id) => this.layer(id));
    const each = (d: SourceDrive, i: number): Doc["drives"] => {
      const path = ["drives", i];
      this.fields(d, path, "drive");
      const move = String(d.move);
      const own = String(d.input).endsWith("#");
      if (own && !/^[^.]*#\./.test(move)) {
        const all = numbered(d.input, Object.keys(src.inputs ?? {}));
        if (!all.length) this.stop([...path, "input"], `no inputs called "${d.input.slice(0, -1)}1", "${d.input.slice(0, -1)}2" and so on`);
        if (/\.scale[XY]?$/.test(move)) this.stop([...path, "input"], `"${d.input}" gives each part the input with its own number, so "move" needs a "#" too, such as "bar#.scaleY". Without one they add up, which a scale can't`);
        return all.flatMap((input) => each({ ...d, input }, i));
      }
      if (/^[$#]/.test(move)) return this.paintedIn(move, [...path, "move"]).flatMap((name) => each({ ...d, move: name }, i));
      const { is } = d;
      if (is === undefined && (!isVec(d.from) || d.from[0] === d.from[1])) this.stop([...path, "from"], 'must be two different numbers: the input range. For one value, write "is" instead');
      if (is !== undefined && (d.from !== undefined || d.stagger !== undefined)) this.stop([...path, "is"], 'is the one value that counts, so leave out "from" and "stagger"');
      if (is === "#" && !/^[^.]*#\./.test(move)) this.stop([...path, "is"], `"#" is a part's own number, so "move" needs one too, such as "bar#.fill"`);
      if (!own) this.input(d.input, [...path, "input"], typeof is === "boolean" ? undefined : "number");
      if (is !== undefined && is !== "#" && typeof is !== typeof src.inputs?.[d.input]) this.stop([...path, "is"], `must be ${typeof src.inputs?.[d.input] === "number" ? 'a number or "#"' : "true or false"}, like "${d.input}" itself`);
      const row = this.row([move]);
      this.checkStagger(d.stagger, row, path);
      const drive = (prop: string, to: Vec) => {
        const base = this.base(prop);
        const later = wait(row, prop.split(".")[0], d.stagger);
        const number = parseInt(prop.slice(move.indexOf("#")));
        const input = own ? d.input.slice(0, -1) + number : d.input;
        if (own) this.input(input, [...path, "input"], "number");
        const when = is === undefined ? { from: d.from!.map((v) => round(v + later, 5)) as Vec } : { is: Number(is === "#" ? number : is) };
        return { input, slot: this.slot(prop, [...path, "move"]), ...when, to: [to[0] - base, to[1] - base] as Vec, smooth: d.smooth ?? (eased.has(input) ? 0 : 0.2) };
      };
      if (isColorProp(move)) {
        if (!Array.isArray(d.to) || d.to.length !== 2) this.stop([...path, "to"], "must be two colors");
        const to = d.to;
        return this.painted(move, path).flatMap((prop) => this.tints(prop, to, [...path, "to"]).map(([p, weights]) => drive(p, weights as Vec)));
      }
      if (!isVec(d.to)) this.stop([...path, "to"], "must be two numbers: the property range");
      const [from, to] = d.to;
      if (move.endsWith(".driven")) this.stop([...path, "move"], '"driven" is how much of the drives gets through, which is for motions to say');
      return this.expand(move, [...path, "move"]).map(({ prop, by }) => drive(prop, [from * by, to * by]));
    };
    const drives = (src.drives ?? []).flatMap(each);
    const moved = new Set(drives.filter((d) => d.from).flatMap((d) => this.lineage(this.slots[d.slot].part)));
    motions.forEach(({ id, tracks }) => tracks.forEach(({ slot }) => {
      const { part, prop } = this.slots[slot];
      if (prop === DRIVEN && !moved.has(part)) this.warn(["motions", id], `counts "${this.parts[part].id}", but no drive with a "from" moves that or anything in it, so there is nothing to see`);
    }));
    const taps = Object.entries(src.taps ?? {}).flatMap(([name, does]) => {
      if (does === null) return [];
      const path = ["taps", name];
      // Everything drawn along a hose or hanging on it belongs to its first joint.
      return this.sides(name, path).flatMap(({ id }) => this.sources[this.index.get(id)!].text ? this.stop(path, `"${id}" is a text, which lets taps through to what is behind it. Put the tap on that, or on the group they are both in`) : this.tap(this.part(this.hoses.get(id)?.joints[0] ?? id, path), does, path, name.endsWith("#") ? Number(id.slice(name.length - 1)) : undefined));
    });
    this.snapLooks(motions);
    this.parts.forEach(({ id, text }, i) => {
      if (text && names(text).includes("number") && !this.slots.some((s) => s.part === i && s.prop === NUMBER)) this.warn([...this.paths[i], "text", "value"], `{number} stays 0. Move "${id}.number" with a motion or a drive`);
    });
    return {
      format: 1, name: src.name, size: src.size, parts: this.parts, order: this.order, limbs: this.limbs,
      slots: this.slots, motions, inputs, layers, drives, taps,
    };
  }

  // Parts

  private collectParts() {
    const add = (part: SourcePart, path: Path, flipped: boolean) => {
      if (this.index.has(part.id)) this.error([...path, "id"], `another part is already called "${part.id}"`);
      this.index.set(part.id, this.sources.length);
      if (flipped) this.flipped.add(this.sources.length);
      this.sources.push({ ...part });
      this.paths.push(path);
    };
    // Limbs and hoses are drawn over hidden bones. Those come first so the drawn part can refer to them.
    const addAll = (part: SourcePart, path: Path, flipped: boolean) => {
      if (part.limb) {
        add({ id: `${part.id}:upper`, parent: part.parent, pivot: part.limb.from }, path, flipped);
        add({ id: `${part.id}:lower`, parent: part.parent, pivot: part.limb.from }, path, flipped);
      }
      if (part.hose) {
        const { joints, end, points, shoulder } = this.hose(part, path, flipped);
        const jiggle = part.jiggle === true ? HOSE_JIGGLE : part.jiggle && { ...HOSE_JIGGLE, ...part.jiggle };
        joints.forEach((id, k) => add({
          id, parent: k ? joints[k - 1] : part.parent, pivot: points[k], tip: points[k + 1], ...(k === 0 && { offset: part.offset, rotate: part.rotate, opacity: part.opacity, route: part.route }),
          // Close to the root a limb is held firmly, so only the rest of it swings.
          ...(k > joints.length / 4 && { jiggle }),
        }, path, flipped));
        const [last, stop] = points.slice(-2);
        if (shoulder) {
          const [from, to] = part.hose.shoulder!.map(([x, y]): Vec => [flipped ? 2 * this.axis - x : x, y]);
          add({ id: shoulder, parent: part.parent, pivot: from, tip: to }, path, flipped);
        }
        add({ id: end, parent: joints.at(-1), pivot: stop, tip: [2 * stop[0] - last[0], 2 * stop[1] - last[1]] }, path, flipped);
        const drawn = part.fill || part.stroke ? { along: part.id, width: part.hose.width } : undefined;
        part = { ...part, parent: joints[0], pivot: points[0], offset: undefined, rotate: undefined, opacity: undefined, route: undefined, jiggle: undefined, shape: part.shape ?? drawn };
      }
      add(part, path, flipped);
    };
    this.src.parts.forEach((part, i) => {
      const path = ["parts", i];
      if (!isObject(part)) this.stop(path, "must be an object");
      this.fields(part, path, "part");
      if (typeof part.id !== "string" || !/^[\w-]+#?$/.test(part.id))
        this.stop([...path, "id"], "every part needs an id made of letters, digits, - or _");
      if (part.limb) {
        this.fields(part.limb, [...path, "limb"], "limb");
        if (!isVec(part.limb.from)) this.stop([...path, "limb", "from"], "must be [x, y]: where the limb joins its parent");
      }
      if (part.mirror !== undefined && part.mirror !== "twin" && part.mirror !== "join")
        this.stop([...path, "mirror"], 'must be "twin", for a second part on the other side, or "join", for the other half of this shape');
      if (part.mirror === "join" && (part.limb || part.hose)) this.stop([...path, "mirror"], '"join" completes a shape. Use "twin" for a limb or a hose');
      if (part.mirror === "twin" && !part.id.endsWith("L")) this.stop([...path, "id"], `a twin is named R where this part is named L, so end the name in L: "${part.id}L"`);
    });
    const listed = this.repeated();
    for (const line of listed.filter(({ part: { id, edge } }) => edge !== undefined && edge !== id)) {
      const [from, to] = [listed.indexOf(line), listed.findIndex(({ part }) => part.id === line.part.edge)];
      const shape = listed[to]?.part;
      if (!shape) this.stop(["parts", line.i, "edge"], `no part called "${line.part.edge}"${suggest(line.part.edge!, listed.map(({ part }) => part.id))}`);
      if (!line.part.stroke || line.part.fill || !shape.fill || shape.stroke) this.stop(["parts", line.i, "edge"], "is for a stroke without a fill, around a shape with a fill and no stroke. A shape with both names itself");
      if (from > to) listed.splice(to, 0, ...listed.splice(from, 1));
    }
    // The whole shape comes first, then its edge, and a smaller one over both. Without the first the background would shine through along the edge.
    for (const line of listed.filter(({ part }) => part.edge !== undefined)) {
      const { part, i } = line;
      if (!part.stroke && part.edge === part.id && typeof part.fill === "string" && part.shape !== undefined && !isAlong(part.shape)) {
        // Where a shape folds, its inside can make a loop that leaves a hole. A stroke of the same color just inside its outline closes that.
        const { minX, minY, maxX, maxY } = bounds(this.shape(part.shape, ["parts", i, "shape"]).map((c) => c.pts));
        line.part = { ...part, stroke: { color: part.fill, width: round(Math.min(maxX - minX, maxY - minY) * 0.12) } };
        for (const id of part.mirror === "twin" ? [part.id, `${part.id.slice(0, -1)}R`] : [part.id]) this.edges.set(id, line.part.stroke!.width);
        continue;
      }
      if (!part.stroke || (part.edge === part.id && !part.fill)) this.stop(["parts", i, "edge"], `"${part.id}" has no ${part.stroke ? "fill" : "stroke"}, so it has no edge of its own to draw`);
      for (const id of part.mirror === "twin" ? [part.edge!, `${part.edge!.slice(0, -1)}R`] : [part.edge!]) this.edges.set(id, part.stroke.width);
      const { id, shape, hose, limb, bones = limb ? [`${id}:upper`, `${id}:lower`] : hose && [id], pivot, morphs, mirror, evenOdd, fill, stroke } = listed.find(({ part: p }) => p.id === part.edge)!.part;
      const bent = shape && !isAlong(shape) ? (bones ? { bones } : { pivot }) : {};
      listed.splice(listed.indexOf(line), 0, { i, part: { id: `${id}:edge`, parent: id, shape: shape ?? (hose && { along: id, width: hose.width }), ...bent, morphs, mirror, evenOdd, fill, stroke } });
      if (part.edge === part.id) line.part = { ...part, stroke: undefined };
    }
    const twins = new Set(listed.filter(({ part: p }) => p.mirror === "twin").map(({ part: p }) => p.id));
    // "armL:2" is a joint of the hose "armL".
    const swap = (id: string) => { const [name, joint] = id.split(":"); return twins.has(name) ? `${name.slice(0, -1)}R${joint ? `:${joint}` : ""}` : id; };
    const across = (v: Vec) => (isVec(v) ? [round(2 * this.axis - v[0]), v[1]] as Vec : v);
    listed.forEach(({ part, i }) => {
      addAll(part, ["parts", i], false);
      if (part.mirror !== "twin") return;
      addAll({
        ...part, id: swap(part.id),
        ...(part.parent !== undefined && { parent: swap(part.parent) }), ...(part.clip !== undefined && { clip: swap(part.clip) }),
        ...(part.pivot && { pivot: across(part.pivot) }), ...(part.tip && { tip: across(part.tip) }), ...(isVec(part.offset) && { offset: [-part.offset[0], part.offset[1]] as Vec }), ...(part.rotate && { rotate: -part.rotate }),
        ...(part.bones && { bones: renamed(part.bones, swap) }), ...(part.edge && { edge: swap(part.edge) }),
        ...(isAlong(part.shape) && { shape: { ...part.shape, along: swap(part.shape.along) } }),
        ...(part.limb && { limb: { ...part.limb, from: across(part.limb.from), to: swap(part.limb.to), bend: part.limb.bend === 0 ? 0 : part.limb.bend === -1 ? 1 : -1 } }),
      }, ["parts", i], true);
    });
  }

  /** Every part, with those called "bar#" written out as bar1, bar2 and so on. */
  private repeated(): { part: SourcePart; i: number }[] {
    const { parts } = this.src;
    const times = (part: SourcePart, i: number, below: string[] = []): number => {
      if (part.repeat) {
        const at: Path = ["parts", i, "repeat"];
        this.fields(part.repeat, at, "repeat");
        const { times, by } = part.repeat;
        if (!Number.isInteger(times) || times < 1 || times > 200) this.stop([...at, "times"], "must be a whole number from 1 to 200");
        if (by !== undefined && !isVec(by)) this.stop([...at, "by"], "must be [x, y]: how far each is from the one before");
        return times;
      }
      const up = parts.findIndex((p) => p.id === part.parent);
      if (!part.parent?.endsWith("#") || up < 0 || below.includes(part.parent)) this.stop(["parts", i, "id"], `"${part.id}" stands for numbered parts. Say how many: "repeat": {"times": 5, "by": [40, 0]}`);
      return times(parts[up], up, [...below, part.parent]);
    };
    return parts.flatMap((part, i) => {
      if (!part.id.endsWith("#")) {
        if (part.repeat) this.stop(["parts", i, "id"], `"${part.id}" repeats, so end its name in "#", which becomes the number: "${part.id}#"`);
        return [{ part, i }];
      }
      return Array.from({ length: times(part, i) }, (_, k) => {
        const own = <T>(name: T): T => (typeof name === "string" && name.endsWith("#") ? name.slice(0, -1) + (k + 1) : name) as T;
        const [dx, dy] = part.repeat?.by ?? [0, 0];
        const [ox, oy] = isVec(part.offset) ? part.offset : [0, 0];
        return { i, part: {
          ...part, id: own(part.id), offset: [round(ox + k * dx), round(oy + k * dy)] as Vec,
          ...(part.parent && { parent: own(part.parent) }), ...(part.clip && { clip: own(part.clip) }), ...(part.bones && { bones: renamed(part.bones, own) }), ...(part.edge && { edge: own(part.edge) }),
          ...(isAlong(part.shape) && { shape: { ...part.shape, along: own(part.shape.along) } }), ...(part.limb && { limb: { ...part.limb, to: own(part.limb.to) } }),
          ...(typeof part.text?.value === "string" && { text: { ...part.text, value: part.text.value.replace(/\{([^{}]*)#\}/g, `{$1${k + 1}}`) } }),
        } };
      });
    });
  }

  private hose(part: SourcePart, path: Path, flipped: boolean): HoseRig {
    const { hose } = part;
    const at = [...path, "hose"];
    if (!isObject(hose)) this.stop(at, 'must be {"path": SVG path data for its middle line, "width": number}');
    this.fields(hose, at, "hose");
    if (part.limb) this.stop(at, "a part is a limb or a hose, not both");
    const contours = this.shape(hose.path, [...at, "path"]);
    if (contours.length !== 1 || contours[0].closed) this.stop([...at, "path"], "must be one open line, from the root to the end");
    const line = measure((flipped ? reflect(contours, this.axis) : contours)[0]);
    const count = hose.joints ?? JOINTS;
    if (!Number.isInteger(count) || count < 2 || count > 16) this.stop([...at, "joints"], "must be a whole number from 2 to 16");
    const [bend, soft] = [hose.bend ?? 0.5, softness(this.src, this.libraries, part)];
    for (const [name, v] of Object.entries({ bend, soft })) if (!(v >= 0 && v <= 1)) this.stop([...at, name], "must be between 0 and 1");
    const points = Array.from({ length: count + 1 }, (_, k) => line(k / count).map((v) => round(v)) as Vec);
    // Every joint after the first takes an equal share when soft is 1. The lower it is, the more goes to the joints near the bend.
    const pull = Array.from({ length: count - 1 }, (_, k) => Math.exp(-(((k + 1) / count - (1 / count + bend * (1 - 2 / count))) ** 2) * (1 / Math.max(soft, 0.02) - 1) * 30));
    const total = pull.reduce((a, b) => a + b, 0);
    if (hose.shoulder && !(Array.isArray(hose.shoulder) && hose.shoulder.length === 2 && hose.shoulder.every(isVec))) this.stop([...at, "shoulder"], "must be [[x, y], [x, y]]: the two points where its outline begins and ends on the body");
    const rig: HoseRig = { shoulder: hose.shoulder && `${part.id}:root`, joints: Array.from({ length: count }, (_, k) => `${part.id}:${k + 1}`), end: `${part.id}:end`, points, line, share: pull.map((v) => v / total) };
    this.hoses.set(part.id, rig);
    return rig;
  }

  private collectLooks() {
    for (const [group, options] of Object.entries(this.src.looks ?? {})) {
      const path: Path = ["looks", group];
      if (!isObject(options) || !Object.keys(options).length) this.stop(path, 'must list the looks to choose from, such as {"calm": ["smile"], "happy": ["grin"]}');
      const looks = Object.entries(options).map(([name, value]): [string, { show: string[]; pose: Pose }] => {
        const at = [...path, name];
        if (!Array.isArray(value)) this.fields(value, at, "look");
        const show = Array.isArray(value) ? value : value.show ?? [];
        if (!Array.isArray(show)) this.stop([...at, "show"], "must be a list of parts");
        return [name, { show: show.flatMap((id) => this.sides(id, at).map((s) => this.hoses.get(s.id)?.joints[0] ?? s.id)), pose: Array.isArray(value) ? {} : value.pose ?? {} }];
      });
      if (group.endsWith("*")) {
        // One group for each side, holding the parts of that side.
        for (const side of ["L", "R"]) this.looks.set(group.slice(0, -1) + side, new Map(looks.map(([name, look]) => [name, { ...look, show: look.show.filter((id) => id.split(":")[0].endsWith(side)) }])));
      } else this.looks.set(group, new Map(looks));
      for (const id of new Set(looks.flatMap(([, look]) => look.show))) {
        if (this.full.has(id)) this.stop(path, `"${id}" is already in another group of looks`);
        const i = this.index.get(id)!;
        this.full.set(id, this.sources[i].opacity || 1);
        if (!looks[0][1].show.includes(id)) this.sources[i] = { ...this.sources[i], opacity: 0 };
      }
    }
  }

  /** What only shows in some looks appears and disappears with them at once: blending two drawings shows both. */
  private snapLooks(motions: Motion[]) {
    const posed = new Set<string>();
    const hidden = new Set<string>();
    for (const options of this.looks.values()) {
      const [[, first], ...others] = [...options];
      for (const [, { show, pose }] of others) {
        for (const id of show) if (!first.show.includes(id)) hidden.add(id);
        for (const prop of Object.keys(pose)) if (!isColorProp(prop)) for (const m of this.expand(prop, ["looks"])) posed.add(m.prop);
      }
    }
    const isHidden = (i: number): boolean => i >= 0 && (hidden.has(this.parts[i].id) || isHidden(this.parts[i].parent));
    // A look that nudges a part which motions also move has to leave the blending on, or cutting a motion short would jerk it.
    const moved = new Set(motions.flatMap((m) => m.tracks.filter((t) => t.keys.some((k, n) => n && k.v !== t.keys[n - 1].v && k.e?.length !== 0)).map((t) => t.slot)));
    for (const [n, slot] of this.slots.entries()) {
      const { id } = this.parts[slot.part];
      if ((slot.prop === OPACITY && this.full.has(id)) || isHidden(slot.part)) slot.snap = true;
      else if (!(slot.prop < OPACITY && moved.has(n)) && posed.has(`${id}.${PROPS[slot.prop] ?? this.morphNames[slot.part][slot.prop - MORPH]}`)) slot.snap = true;
    }
  }

  /** Works out pivots in canvas space, applies offsets, and sorts parents before children. */
  private placeParts() {
    const visiting = new Set<number>();
    const place = (i: number) => {
      if (this.order.includes(i)) return;
      const part = this.sources[i];
      if (visiting.has(i)) this.stop([...this.paths[i], "parent"], `"${part.id}" is its own ancestor`);
      visiting.add(i);
      let shift: Vec = [0, 0];
      let inherited: Vec = [0, 0];
      const follows = this.follows(part);
      const up = part.parent === undefined ? follows : this.hoses.get(part.parent);
      // What is attached to a hose sits at its end. What is drawn along it starts at its root.
      const attached = up !== undefined && up !== follows;
      if (up) part.parent = attached ? up.end : up.joints[0];
      if (part.parent !== undefined) {
        const parent = this.part(part.parent, [...this.paths[i], "parent"]);
        if (this.sources[parent].limb)
          this.stop([...this.paths[i], "parent"], `"${part.parent}" is a limb and can't have children. Attach to "${this.sources[parent].limb!.to}" instead`);
        place(parent);
        [shift, inherited] = [this.shifts[parent], this.pivots[parent]];
      }
      for (const field of ["pivot", "tip", "offset"] as const)
        if (part[field] !== undefined && !isVec(part[field])) this.stop([...this.paths[i], field], "must be [x, y]");
      const [ox, oy] = part.offset ?? [0, 0];
      this.shifts[i] = [shift[0] + ox, shift[1] + oy];
      if (follows) {
        const root = this.part(follows.joints[0], this.paths[i]);
        place(root);
        this.shifts[i] = this.shifts[root];
      }
      const start = part.route && (this.route(i).pts.slice(0, 2) as Vec);
      let pivot = part.pivot ?? (attached ? up.points.at(-1) : start);
      if (start && pivot && Math.hypot(pivot[0] - start[0], pivot[1] - start[1]) > 1)
        this.warn([...this.paths[i], "route"], `starts at [${start.map((v) => round(v, 1)).join(", ")}], away from the pivot of "${part.id}", so the part will move beside the line. Start the path at the pivot, or leave "pivot" out to turn around the start`);
      if (!pivot && isVec(part.text?.at)) pivot = part.text.at;
      if (!pivot && part.shape !== undefined) {
        const box = bounds(this.outline(i, part.shape, [...this.paths[i], "shape"]).map((c) => c.pts));
        pivot = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
      }
      this.pivots[i] = pivot ? [pivot[0] + this.shifts[i][0], pivot[1] + this.shifts[i][1]] : inherited;
      this.order.push(i);
    };
    this.sources.forEach((_, i) => place(i));
  }

  /** How far the head is above the ground: what tells how large a character is, however much of the canvas it fills. */
  private stature(): number | undefined {
    const [root, head] = ["root", "head"].map((id) => this.pivots[this.index.get(id) ?? -1]);
    return root && head && root[1] > head[1] ? root[1] - head[1] : undefined;
  }

  /** Where a limb runs at rest, if that can be told. */
  private line(id: string): Line | undefined {
    const i = this.index.get(id);
    if (i === undefined) return undefined;
    const points = this.hoses.get(id)?.points;
    const { tip } = this.sources[i];
    const placed = ([x, y]: Vec): Vec => [x + this.shifts[i][0], y + this.shifts[i][1]];
    const [from, to] = points ? [placed(points[0]), placed(points.at(-1)!)] : [this.pivots[i], tip && placed(tip)];
    return to && [from, to];
  }

  /** What the head covers of the arms behind it. */
  private head(): (x: number, y: number) => boolean {
    const [head, arm] = ["head", "armL"].map((id) => this.index.get(id) ?? -1);
    const inside = (i: number) => {
      for (let k = i; k >= 0 && this.parts[k].opacity; k = this.parts[k].parent) if (k === head) return true;
      return false;
    };
    const covers = this.sources.flatMap((p, i) => (p.shape && p.fill && i > arm && inside(i) ? [{ outline: this.outline(i, p.shape, this.paths[i]).map((c) => c.pts), shift: this.shifts[i] }] : []));
    return (x, y) => covers.some(({ outline, shift }) => contains(outline, x - shift[0], y - shift[1]));
  }

  /** The line a part travels along, where it belongs. */
  private route(i: number): Contour {
    const { route } = this.sources[i];
    const at = [...this.paths[i], "route"];
    if (!isObject(route)) this.stop(at, 'must be {"path": SVG path data for the way to go} or {"along": the part that is the way}, with "turn": true to face along it');
    this.fields(route, at, "route");
    const way = route.along === undefined ? undefined : this.sources[this.part(route.along, [...at, "along"])];
    if (way && !way.shape) this.stop([...at, "along"], `"${route.along}" has no shape to travel along`);
    const contours = this.shape((way?.shape ?? route.path)!, [...at, way ? "along" : "path"]);
    if (contours.length !== 1) this.stop([...at, "path"], "must be one line without gaps");
    return shut((this.flipped.has(i) ? reflect(contours, this.axis) : contours)[0]);
  }

  private walk(i: number): Part["route"] {
    const line = measure(this.route(i));
    const apart = ([x, y]: number[], [ex, ey]: number[]) => Math.hypot(ex - x, ey - y);
    const closed = apart(line(0), line(1)) < 0.01;
    const length = Array.from({ length: 32 }, (_, k) => apart(line(k / 32), line((k + 1) / 32))).reduce((a, b) => a + b);
    const count = Math.min(256, Math.max(16, Math.ceil(length / 2)));
    const [x, y] = line(0);
    const points = Array.from({ length: count + 1 }, (_, k) => line(k / count)).flatMap(([px, py]) => [round(px - x), round(py - y)]);
    if (!this.sources[i].route!.turn) return { closed, points };
    const heading = (t: number) => {
      const [a, b] = [t - 0.2 / count, t + 0.2 / count].map((v) => line(closed ? v - Math.floor(v) : Math.min(1, Math.max(0, v))));
      return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    };
    const turns = [0];
    for (let k = 1; k <= count; k++) {
      const by = heading(k / count) - heading((k - 1) / count);
      turns.push(turns[k - 1] + by - 360 * Math.round(by / 360));
    }
    return { closed, points, turns: turns.map((v) => round(v, 2)) };
  }

  /** The hose a part is drawn along, if any. */
  private follows(part: SourcePart): HoseRig | undefined {
    return isAlong(part.shape) ? this.hoses.get(part.shape.along) : undefined;
  }

  /** A part's shape where it belongs: flipped for a twin, completed for a joined half. */
  private outline(i: number, shape: Shape, path: Path): Contour[] {
    const contours = this.shape(shape, path);
    const whole = isAlong(shape) ? contours : this.flipped.has(i) ? reflect(contours, this.axis) : this.sources[i].mirror === "join" ? join(contours, this.axis) : contours;
    // A little less than half the stroke, so that nothing shows between the two.
    const edge = this.edges.get(this.sources[i].id);
    return edge ? inset(whole, edge * 0.48) : whole;
  }

  private buildPart(i: number) {
    const part = this.sources[i];
    const path = this.paths[i];
    const parent = part.parent === undefined ? -1 : this.index.get(part.parent)!;
    const pivot = this.pivots[i];
    const from = parent < 0 ? [0, 0] : this.pivots[parent];
    const out: Part = { id: part.id, parent, x: round(pivot[0] - from[0]), y: round(pivot[1] - from[1]), opacity: part.opacity ?? 1 };
    this.parts[i] = out;
    if (part.rotate !== undefined && !Number.isFinite(part.rotate)) this.error([...path, "rotate"], "must be a number of degrees: how far it is turned at rest");
    if (part.rotate) out.rotate = part.rotate;
    if (part.rotate && (part.bones || part.limb)) this.error([...path, "rotate"], "turns a part that keeps its shape. This one bends, so turn what it hangs on");
    if (part.route) out.route = this.walk(i);
    this.morphNames[i] = [...(part.turn ? TURNS : []), ...Object.keys(part.morphs ?? {})];

    const shares = Object.entries(part.bones && !Array.isArray(part.bones) ? part.bones : {});
    for (const [id, share] of shares) if (!(share >= 0 && share <= 1)) this.stop([...path, "bones", id], "must be from 0 to 1: how far the shape goes along with this bone at most");
    if (shares.length && !shares.some(([, share]) => share === 1)) this.stop([...path, "bones"], "needs a bone with 1, which holds what the others leave");
    const joints = (id: string) => {
      const hose = this.hoses.get(id);
      return hose ? [...(hose.shoulder ? [hose.shoulder] : []), ...hose.joints] : [id];
    };
    const bent = part.bones ? named(part.bones).flatMap(joints) : this.follows(part)?.joints;
    let bones = bent?.map((id) => this.part(id, [...path, "bones"]));
    let contours = part.shape === undefined ? undefined : this.outline(i, part.shape, [...path, "shape"]);
    if (part.limb) {
      const curve = this.limb(i, part.limb, path);
      if (contours) bones = [i - 2, i - 1];
      else {
        // Without a stroke it only holds the bones that other parts bend with.
        const hidden = !part.fill && !part.stroke && this.sources.some((p) => p.bones && named(p.bones).some((id) => id === `${part.id}:upper` || id === `${part.id}:lower`));
        if (!hidden) [out.limb, out.paths] = [this.limbs.length - 1, [{ closed: false, pts: curve.map((v) => round(v)) }]];
        if (!hidden && (part.fill || !part.stroke)) this.error(path, `limb "${part.id}" is drawn as a line, so it needs a "stroke" and no "fill". Give it a "shape" to use your own artwork`);
      }
    }
    if (part.fill && isAlong(part.shape) && part.shape.width === undefined) this.error(path, `"${part.id}" has a fill but no width, so it is only a line. Give the ${part.hose ? "hose" : "shape"} a "width"`);
    if (part.bones && !contours) this.error([...path, "bones"], "only a part with a shape can bend along bones");
    if (contours && !part.fill && !part.stroke && !this.sources.some((p) => p.clip === part.id)) this.error(path, `"${part.id}" has a shape but no fill or stroke, and nothing is clipped to it, so it would be invisible`);
    if (part.text) out.text = this.text(i, part.text, path);
    else if (!out.paths && !contours && (part.fill || part.stroke)) this.error(path, `"${part.id}" has a fill or stroke but no shape`);
    if (!contours && part.morphs) this.error([...path, "morphs"], "only a part with a shape can morph");

    if (contours) {
      const shift = this.shifts[i];
      const origin = bones ? [-shift[0], -shift[1]] : [pivot[0] - shift[0], pivot[1] - shift[1]];
      const place = (c: Contour) => ({ closed: c.closed, pts: c.pts.map((v, k) => round(v - origin[k % 2])) });
      // The last side of an edge has to bend as that of the shape over it does.
      const edge = part.edge !== undefined || part.id.endsWith(":edge");
      const across = contours.map((c) => (bones ? this.crossings(bones, (edge ? shut(c) : c).pts, shift, path) : []));
      const spine = !!bones && !part.fill && contours.every((c) => this.spine(bones, c.pts, shift, part.stroke!.width, path));
      // The two sides of an arm bend tighter than two bones do.
      const pieces = !spine && bones?.some((b) => [...this.hoses.values()].some(({ joints }) => joints.includes(this.sources[b].id))) ? 8 : 4;
      const refine = (c: Contour, n: number) => (bones ? subdivide(edge ? shut(c) : c, pieces, (k) => across[n][k]) : c);
      out.paths = contours.map((c, n) => place(refine(c, n)));
      out.morphs = part.morphs && Object.keys(part.morphs).map((name) => this.morph(i, name, contours!, path).map((c, n) => {
        const target = place(refine(c, n));
        return target.pts.map((v, k) => round(v - out.paths![n].pts[k]));
      }));
      if (bones) out.skin = { bones, weights: this.weights(bones, out.paths, path, shares.flatMap(([id, share]) => joints(id).map(() => share)), spine) };
      if (part.evenOdd) out.evenOdd = true;
    }
    if (part.fill) out.fill = this.paint(part.fill, i, [...path, "fill"]);
    if (part.stroke) {
      this.fields(part.stroke, [...path, "stroke"], "stroke");
      if (!(part.stroke.width > 0)) this.error([...path, "stroke", "width"], "must be a number above 0");
      out.stroke = {
        color: this.color(part.stroke.color, [...path, "stroke", "color"]), width: part.stroke.width,
        // Round ends would reach into the gaps between dashes.
        cap: part.stroke.cap ?? (part.stroke.dash ? "butt" : "round"), join: part.stroke.join ?? "round",
        ...(part.stroke.dash && { dash: this.dash(part.stroke.dash, part.stroke.cap, [...path, "stroke", "dash"]) }),
      };
    }
    if (part.jiggle) {
      const settings = { ...JIGGLE, ...(part.jiggle === true ? {} : part.jiggle) };
      this.fields(settings, [...path, "jiggle"], "jiggle");
      let tip = part.tip;
      if (!tip && contours) {
        const box = bounds(contours.map((c) => c.pts));
        tip = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
      }
      const [dx, dy] = tip ? [tip[0] + this.shifts[i][0] - pivot[0], tip[1] + this.shifts[i][1] - pivot[1]] : [0, 0];
      if (Math.hypot(dx, dy) < 1)
        this.error([...path, "jiggle"], `"${part.id}" needs a pivot at one end (or a "tip"), or it has nothing to swing`);
      out.jiggle = {
        stiffness: settings.stiffness, damping: settings.damping, amount: settings.amount,
        limit: settings.limit, length: round(Math.hypot(dx, dy)), angle: round(Math.atan2(dy, dx), 6),
      };
    }
  }

  private text(i: number, text: SourceText, path: Path): Part["text"] {
    const part = this.sources[i];
    const at: Path = [...path, "text"];
    if (!isObject(text)) this.stop(at, 'must be {"value": the words, "at": [x, y], "size": number}');
    this.fields(text, at, "text");
    for (const field of ["shape", "stroke", "morphs", "bones", "limb", "hose", "mirror"] as const) if (part[field] !== undefined) this.error([...path, field], `a text can't have a "${field}". Give that a part of its own`);
    if (typeof part.fill !== "string") this.error([...path, "fill"], "a text needs one color to be written in");
    if (typeof text.value !== "string") this.stop([...at, "value"], "must be the words to show");
    if (!isVec(text.at)) this.stop([...at, "at"], "must be [x, y], with y halfway up the capitals");
    for (const field of ["size", "width"] as const) if (!(text[field]! > 0) && (field === "size" || text.width !== undefined)) this.error([...at, field], "must be a number above 0");
    const { weight = 700, align = "center", decimals = 0, lines = 1, valign = "middle", max, zero } = text;
    if (!Number.isInteger(lines) || lines < 1) this.error([...at, "lines"], "must be a whole number from 1 up");
    if (lines > 1 && text.width === undefined) this.error([...at, "lines"], 'need a "width", or there is no telling where a line ends');
    if (!["top", "middle", "bottom"].includes(valign)) this.error([...at, "valign"], 'must be "top", "middle" or "bottom"');
    if (max !== undefined && !Number.isFinite(max)) this.error([...at, "max"], "must be a number");
    if (zero !== undefined && zero !== false) this.error([...at, "zero"], "can only be false, for an input that goes on showing what it was when it goes to 0");
    if (zero === false && text.value.includes("{number}")) this.error([...at, "zero"], "is for inputs. {number} passes through every value on its way, so show the input itself");
    if (!(weight >= 100 && weight <= 900)) this.error([...at, "weight"], "must be from 100 (thin) to 900 (heavy)");
    if (!["left", "center", "right"].includes(align)) this.error([...at, "align"], 'must be "left", "center" or "right"');
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 6) this.error([...at, "decimals"], "must be a whole number from 0 to 6");
    return {
      words: text.value.split(/\{([^{}]*)\}/), at: text.at.map((v, k) => round(v + this.shifts[i][k] - this.pivots[i][k])) as Vec, size: text.size, weight,
      ...(text.font && { font: text.font }), align, ...(text.width && { width: text.width }), ...(lines > 1 && { lines }), ...(lines > 1 && valign !== "middle" && { valign }), decimals, ...(max !== undefined && { max }), ...(zero === false && { zero }),
    };
  }

  private dash(dash: number[], cap: string | undefined, path: Path): number[] {
    const lengths = (from: number) => dash.filter((_, k) => k % 2 === from);
    if (!Array.isArray(dash) || !dash.length || dash.length % 2 || !dash.every((v) => v >= 0)) this.stop(path, "must be [length of a dash, length of a gap], and can go on with more pairs");
    if (!lengths(1).some((v) => v > 0)) this.stop(path, "has no gaps. Leave it out for a solid line");
    if (cap !== "round" && lengths(0).includes(0)) this.stop(path, 'a dash of 0 only shows with "cap": "round", which makes it a dot');
    return dash;
  }

  /**
   * Lets a head seen from the front turn. The face lies on a ball: its middle goes furthest and its edge
   * stays where it is, so that what is on the far side gets narrower.
   */
  private turnHead(head: number, turn: NonNullable<SourcePart["turn"]>) {
    const path: Path = [...this.paths[head], "turn"];
    this.fields(turn, path, "turn");
    const { ball, skull } = turn;
    if (!Array.isArray(ball) || ball.length !== 4 || !ball.every(Number.isFinite) || !(ball[2] > 0 && ball[3] > 0)) this.stop([...path, "ball"], "must be [cx, cy, rx, ry]: the oval that the face fills");
    if (turn.by !== undefined && !isVec(turn.by)) this.stop([...path, "by"], "must be [x, y]: how far the middle of the face goes");
    const [cx, cy, rx, ry] = [ball[0] + this.shifts[head][0], ball[1] + this.shifts[head][1], ball[2], ball[3]];
    const by = turn.by ?? [round(rx * 0.26, 1), round(ry * 0.23, 1)] as Vec;
    const bone = skull === undefined ? -1 : this.part(skull, [...path, "skull"]);
    if (bone >= 0 && !this.parts[bone].paths) this.stop([...path, "skull"], `"${skull}" has no shape`);
    const edges = bone < 0 ? [] : this.parts[bone].paths!.map(({ pts }) => flatten(pts).map((v, k) => v + this.pivots[bone][k % 2]));
    /** How far the face goes on in a direction: to the edge of the ball, or of the skull if that comes first. */
    const reach = (dx: number, dy: number) => {
      let far = 1 / Math.hypot(dx / rx, dy / ry);
      for (const p of edges) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const [ax, ay, ex, ey] = [p[j] - cx, p[j + 1] - cy, p[i] - p[j], p[i + 1] - p[j + 1]];
        const cross = dx * ey - dy * ex;
        const [t, u] = [(ax * ey - ay * ex) / cross, (ax * dy - ay * dx) / cross];
        if (t > 0 && t < far && u >= 0 && u <= 1) far = t;
      }
      return far;
    };
    /** The outline barely changes: the chin goes along a little, and what is on top of the head goes the other way. */
    const rim = (y: number) => { const v = (y - cy) / ry; return v > 0 ? 0.14 * Math.min(1, v) : 0.18 * Math.max(-1, v); };
    /** How far out a place is, from 0 in the middle of the face to 1 where it ends. */
    const out = (x: number, y: number) => { const away = Math.hypot(x - cx, y - cy); return away < 1e-6 ? 0 : away / reach((x - cx) / away, (y - cy) / away); };
    const share = (x: number, y: number, depth: number, flat: number) => {
      if (depth < 0) return depth;
      // Something stiff goes as far as the face under it does on average.
      const middle = Math.max(0, 1 - (Math.max(0, out(x, y) - flat) / (1 - flat)) ** 2) * (1 - flat ** 2 / 2);
      return depth * middle + rim(y) * (1 - middle);
    };
    const depths = new Map([[head, 1]]);
    const gone = new Map([[head, 0]]);
    /** How far out from the middle of the face the parts of something stiff go along as one piece. */
    const flats = new Map([[head, 0]]);
    /** For glasses that is up to the rims. What is left are the two arms that go back to the ears. */
    const rims = (i: number) => {
      const under = (k: number): boolean => k === i || (k >= 0 && under(this.parts[k].parent));
      const contours = this.parts.flatMap(({ paths }, k) => (paths && under(k) ? paths.map(({ pts }) => pts.map((v, n) => v + this.pivots[k][n % 2])) : []));
      const tall = contours.map((pts) => bounds([pts])).map(({ minY, maxY }) => maxY - minY);
      return Math.min(0.95, Math.max(0, ...contours.filter((_, n) => tall[n] > Math.max(...tall) / 2).flatMap((pts) => flatten(pts).flatMap((x, n, all) => (n % 2 ? [] : [out(x, all[n + 1])])))));
    };
    this.parts[head].morphs = [[], [], ...(this.parts[head].morphs ?? [])];
    for (const i of this.order) {
      const { parent, paths, skin } = this.parts[i];
      if (i !== head && !depths.has(parent)) continue;
      const depth = this.sources[i].depth ?? depths.get(i === head ? i : parent)!;
      const flat = this.sources[i].stiff ? rims(i) : flats.get(i === head ? i : parent)!;
      const [px, py] = this.pivots[i];
      // The joints of a hose stay in line, and what is bent by bones goes where they go.
      const still = i === head || !!skin || this.follows(this.sources[i]) || /:(?!1$)/.test(this.parts[i].id);
      const at = still ? gone.get(i === head ? i : parent)! : share(px, py, depth, flat);
      depths.set(i, depth);
      flats.set(i, flat);
      gone.set(i, at);
      const points = skin ? undefined : paths?.map(({ pts }) => {
        const d = (k: number, x = 0, y = 0) => share(pts[k] + px + x, pts[k + 1] + py + y, depth, flat) - at;
        return Array.from({ length: pts.length / 2 }, (_, n) => {
          const anchor = (n + [0, -1, 1][n % 3]) * 2;
          const [hx, hy] = [pts[n * 2] - pts[anchor], pts[n * 2 + 1] - pts[anchor + 1]];
          const long = Math.hypot(hx, hy);
          // A handle takes what its anchor does and how that changes in its direction, so a smooth join stays smooth.
          const step = rx * 0.01;
          const slope = long < 1e-6 ? 0 : (d(anchor, (hx / long) * step, (hy / long) * step) - d(anchor, (-hx / long) * step, (-hy / long) * step)) / (2 * step);
          return round(d(anchor) + slope * long);
        });
      });
      if (i === head) {
        // Its own shape turns by the morphs themselves.
        const [own, morphs] = [points ?? paths?.map(({ pts }) => pts.filter((_, k) => k % 2).fill(0)) ?? [], this.parts[i].morphs!];
        morphs[0] = own.map((c) => c.flatMap((v) => [round(v * by[0]), 0]));
        morphs[1] = own.map((c) => c.flatMap((v) => [0, round(v * by[1])]));
      } else {
        const pivot = round(at - gone.get(parent)!);
        if (pivot || points?.some((c) => c.some((v) => v))) this.parts[i].turn = { of: head, by, pivot, ...(points && { points }) };
      }
    }
  }

  /** A clip holds for everything below its part, along with any clip further down. */
  private clipParts() {
    const clips: number[][] = [];
    for (const i of this.order) {
      const [part, { parent, paths }] = [this.sources[i], this.parts[i]];
      const own = part.clip === undefined ? [] : [this.part(part.clip, [...this.paths[i], "clip"])];
      if (own.length && this.sources[own[0]].shape === undefined) this.error([...this.paths[i], "clip"], `"${part.clip}" has no shape to clip to`);
      clips[i] = [...new Set([...(clips[parent] ?? []), ...own])];
      if (paths && clips[i].length) this.parts[i].clip = clips[i];
    }
  }

  /** Places the middle joint of a limb and returns its curve at rest. */
  private limb(i: number, limb: NonNullable<SourcePart["limb"]>, path: Path): number[] {
    const target = this.part(limb.to, [...path, "limb", "to"]);
    const [upper, lower] = [i - 2, i - 1];
    const [from, to] = [this.pivots[upper], this.pivots[target]];
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (distance < 1) this.stop([...path, "limb"], `starts and ends at the same point: move "from", or the pivot of "${limb.to}"`);
    const bend = limb.bend ?? 1;
    if (![1, -1, 0].includes(bend)) this.stop([...path, "limb", "bend"], "must be 1 or -1, which side the joint bends to, or 0 for a limb without one, which stretches and shrinks");
    const half = distance / 2;
    const out = Math.sqrt((half * (1 + (limb.slack ?? 0.05))) ** 2 - half ** 2) * bend;
    const [ux, uy] = [(to[0] - from[0]) / distance, (to[1] - from[1]) / distance];
    const knee: Vec = [from[0] + ux * half + uy * out, from[1] + uy * half - ux * out];
    this.pivots[lower] = knee;
    const parent = this.parts[lower].parent;
    const base = parent < 0 ? [0, 0] : this.pivots[parent];
    [this.parts[lower].x, this.parts[lower].y] = [round(knee[0] - base[0]), round(knee[1] - base[1])];
    this.sources[upper] = { ...this.sources[upper], tip: knee };
    this.sources[lower] = { ...this.sources[lower], tip: to };
    this.limbs.push({
      upper, lower, target, bend,
      lengths: [Math.hypot(knee[0] - from[0], knee[1] - from[1]), Math.hypot(to[0] - knee[0], to[1] - knee[1])],
      angles: [Math.atan2(knee[1] - from[1], knee[0] - from[0]), Math.atan2(to[1] - knee[1], to[0] - knee[0])],
    });
    return limbCurve(from, knee, to);
  }

  /** Each point follows the bones nearest to it, blending smoothly around the joints. What a bone with a share below 1 leaves goes to those with 1. */
  private segments(bones: number[], path: Path): number[][] {
    return bones.map((bone) => {
      const child = bones.find((b) => this.sources[b].parent === this.sources[bone].id);
      // The tips of a limb's bones are worked out from places that have already moved.
      const shift = /:(upper|lower)$/.test(this.sources[bone].id) ? [0, 0] : this.shifts[bone];
      const tip = this.sources[bone].tip;
      const end = child !== undefined ? this.pivots[child] : tip && [tip[0] + shift[0], tip[1] + shift[1]];
      if (!end) this.stop([...path, "bones"], `bone "${this.sources[bone].id}" needs a "tip": where the bone ends`);
      return [...this.pivots[bone], ...end];
    });
  }

  /** Which sides of a shape run straight across a hose, as the hem of a sleeve does. The middle of one follows other joints than its corners do, and would bulge if it could. */
  private crossings(bones: number[], pts: number[], [dx, dy]: Vec, path: Path): boolean[] {
    const hoses = new Set([...this.hoses.values()].flatMap(({ joints, end }) => [...joints, end]));
    const segments = this.segments(bones, path);
    return Array.from({ length: (pts.length - 2) / 6 }, (_, n) => {
      const [ax, ay, px, py, qx, qy, bx, by] = pts.slice(n * 6, n * 6 + 8);
      const [sx, sy] = [bx - ax, by - ay];
      const long = Math.hypot(sx, sy);
      if (long < 1e-6 || [[px, py], [qx, qy]].some(([x, y]) => Math.abs((x - ax) * sy - (y - ay) * sx) > long * long * 0.15)) return false;
      const [x, y] = [(ax + bx) / 2 + dx, (ay + by) / 2 + dy];
      const gaps = segments.map(([ax, ay, bx, by]) => {
        const u = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        return Math.hypot(x - ax - u * (bx - ax), y - ay - u * (by - ay));
      });
      const near = gaps.indexOf(Math.min(...gaps));
      const [cx, cy] = [segments[near][2] - segments[near][0], segments[near][3] - segments[near][1]];
      return hoses.has(this.sources[bones[near]].id) && Math.abs(sx * cx + sy * cy) < long * Math.hypot(cx, cy) * 0.35;
    });
  }

  /** Whether a line runs down the middle of its bones and is as wide as the limb itself. Its weights change too suddenly there for its handles to follow. */
  private spine(bones: number[], pts: number[], [dx, dy]: Vec, width: number, path: Path): boolean {
    const segments = this.segments(bones, path);
    return pts.every((_, k) => k % 6 || segments.some(([ax, ay, bx, by]) => {
      const [x, y] = [pts[k] + dx - ax, pts[k + 1] + dy - ay];
      const u = Math.min(1, Math.max(0, (x * (bx - ax) + y * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      return Math.hypot(x - u * (bx - ax), y - u * (by - ay)) < width / 2;
    }));
  }

  private weights(bones: number[], contours: Contour[], path: Path, shares: number[], spine: boolean): number[][] {
    const segments = this.segments(bones, path);
    // What stays on the body has to end exactly where the lines of the body begin.
    const held = new Set([...this.hoses.values()].map(({ shoulder }) => shoulder));
    const at = (x: number, y: number): number[] => {
      const near = segments.map(([ax, ay, bx, by], b) => {
        const length = (bx - ax) ** 2 + (by - ay) ** 2;
        const u = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length));
        const gap = (x - ax - u * (bx - ax)) ** 2 + (y - ay - u * (by - ay)) ** 2;
        return 1 / (gap + (held.has(this.sources[bones[b]].id) ? 0.002 : 0.02) * length) ** 2;
      });
      const total = near.reduce((a, b) => a + b, 0);
      if (!shares.length) return near.map((w) => w / total);
      const holding = near.reduce((sum, w, b) => sum + (shares[b] === 1 ? w : 0), 0);
      const left = near.reduce((sum, w, b) => sum + (w / total) * (1 - shares[b]), 0);
      return near.map((w, b) => (w / total) * shares[b] + (shares[b] === 1 ? (left * w) / holding : 0));
    };
    return contours.map(({ pts }) => {
      const straight = this.crossings(bones, pts, [0, 0], path);
      const out: number[] = [];
      for (let k = 0; k < pts.length; k += 2) {
        const anchor = k + [0, -2, 2][(k / 2) % 3];
        const [x, y] = [pts[anchor], pts[anchor + 1]];
        const [hx, hy] = [pts[k] - x, pts[k + 1] - y];
        const long = Math.hypot(hx, hy);
        const own = at(x, y);
        // A handle takes what its anchor does and how that changes in its direction, so a smooth join stays smooth and the line between two bends evenly.
        if (!spine && long > 1e-6 && !straight[Math.floor((k / 2 - 1) / 3)]) {
          const step = Math.min(1, long / 4);
          const [ahead, behind] = [1, -1].map((way) => at(x + (hx / long) * step * way, y + (hy / long) * step * way));
          out.push(...own.map((w, b) => round(w + ((ahead[b] - behind[b]) / (2 * step)) * long, 5)));
        } else out.push(...own.map((w) => round(w, 5)));
      }
      return out;
    });
  }

  private morph(i: number, name: string, base: Contour[], path: Path): Contour[] {
    const part = this.sources[i];
    const at = [...path, "morphs", name];
    if (PROPS.includes(name) || name === "scale") this.error(at, `"${name}" is already the name of a property`);
    const target = this.outline(i, part.morphs![name], at);
    const count = (c: Contour[]) => c.map((k) => (k.pts.length - 2) / 6).join("+");
    if (count(target) !== count(base))
      this.stop(at, `has ${count(target)} segments but the shape has ${count(base)}. A morph must use the same path commands in the same order`);
    return target;
  }

  private shape(shape: Shape, path: Path): Contour[] {
    if (typeof shape === "string") {
      try {
        return parsePath(shape);
      } catch (error) {
        this.stop(path, (error as Error).message);
      }
    }
    const numbers = (v: unknown, counts: number[]) => Array.isArray(v) && counts.includes(v.length) && v.every(Number.isFinite);
    if (isObject(shape) && "ellipse" in shape && numbers(shape.ellipse, [4])) return ellipse(...shape.ellipse);
    if (isObject(shape) && "rect" in shape && numbers(shape.rect, [4, 5]))
      return rect(...(shape.rect as [number, number, number, number, number?]));
    if (isAlong(shape)) {
      this.fields(shape, path, "along");
      const hose = this.hoses.get(shape.along);
      if (!hose) this.stop([...path, "along"], `no hose called "${shape.along}"${suggest(shape.along, [...this.hoses.keys()])}`);
      const { span = [0, 1], width, ends = [1, 1] } = shape;
      for (const [name, v] of Object.entries({ span, ends })) if (!isVec(v)) this.stop([...path, name], "must be two numbers");
      const widths = typeof width === "number" ? [width, width] : width;
      if (widths !== undefined && !isVec(widths)) this.stop([...path, "width"], "must be a number, or two: at the root and at the end");
      return [along(hose.line, span, widths, ends, shape.open)];
    }
    this.stop(path, 'must be SVG path data, {"ellipse": [cx, cy, rx, ry]}, {"rect": [x, y, width, height, radius]} or {"along": a hose, "width": number}');
  }

  private paint(paint: SourcePaint, i: number, path: Path): Paint {
    if (typeof paint === "string") return { color: this.color(paint, path) };
    const local = ([x, y]: Vec): Vec => {
      const p = [this.flipped.has(i) ? 2 * this.axis - x : x, y];
      return [round(p[0] + this.shifts[i][0] - this.pivots[i][0]), round(p[1] + this.shifts[i][1] - this.pivots[i][1])];
    };
    if (!Array.isArray(paint.stops) || paint.stops.length < 2) this.stop([...path, "stops"], "must list at least two [position, color] pairs");
    const stops = paint.stops.map((stop, k) => {
      if (!Array.isArray(stop) || typeof stop[0] !== "number") this.stop([...path, "stops", k], 'must be a [position, color] pair, such as [0, "#ffffff"]');
      return { at: stop[0], color: this.color(stop[1], [...path, "stops", k]) };
    });
    if ("linear" in paint && isVec(paint.linear.from) && isVec(paint.linear.to))
      return { linear: { from: local(paint.linear.from), to: local(paint.linear.to) }, stops };
    if ("radial" in paint && isVec(paint.radial.center) && paint.radial.radius > 0)
      return { radial: { center: local(paint.radial.center), radius: paint.radial.radius }, stops };
    this.stop(path, 'must be a color, {"linear": {"from", "to"}, "stops"} or {"radial": {"center", "radius"}, "stops"}');
  }

  private color(value: string, path: Path): string {
    let color = value;
    if (typeof value === "string" && value.startsWith("$")) {
      const { colors = {} } = this.src;
      if (!(value.slice(1) in colors)) this.stop(path, `no color called "${value.slice(1)}"${suggest(value.slice(1), Object.keys(colors))}`);
      color = colors[value.slice(1)];
    }
    if (typeof color !== "string" || !/^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(color))
      this.stop(path, `"${color}" is not a color. Use #rrggbb, #rrggbbaa or $name`);
    return color.toLowerCase();
  }

  private checkRig() {
    const { rig = {} } = this.src;
    const found = (...ids: string[]) => ids.filter((id) => this.index.has(id));
    const [eyes, feet] = [found("eyes").length ? ["eyes"] : found("eyeL", "eyeR"), [["footL", "footR"], ["nearFoot", "farFoot"], ["hindNearPaw", "foreFarPaw", "hindFarPaw", "foreNearPaw"]].map((ids) => found(...ids)).find((ids) => ids.length) ?? []];
    this.fields(rig, ["rig"], "rig");
    this.rig = { root: found("root")[0], body: found("body")[0], shadow: found("shadow")[0], ...(eyes.length && { eyes }), ...(feet.length && { feet }), ...rig };
    for (const role of ["root", "body", "shadow"] as const) if (rig[role] !== undefined) this.part(rig[role], ["rig", role]);
    for (const role of ["eyes", "feet"] as const) if (rig[role]) this.rig[role] = rig[role].flatMap((id, i) => this.sides(id, ["rig", role, i]).map((s) => s.id));
  }

  // Motion

  private motion(id: string, source: NonNullable<Source["motions"]>[string]): Motion {
    this.loan = this.loans.get(id);
    const path: Path = this.loan ? ["use", this.loan.index] : ["motions", id];
    this.fields(source, path, "motion");
    const tracks = new Map<string, Key[]>();
    const placed = new Set<string>();
    const events: NonNullable<Motion["events"]> = [];
    const switches = new Map<string, [time: number, look: string][]>();
    const row = this.row([...(source.beats ?? []).flatMap(movers), ...Object.keys(source.tracks ?? {})]);
    this.checkStagger(source.stagger, row, path);
    const behind = this.trail(source.lag, [...path, "lag"]);
    // Raw keys say exactly when, so what hoses do by themselves is only for beats.
    const lags = new Map([...this.hoses.keys()].flatMap((hose) => [...this.trail({ [hose]: HOSE_LAG }, path)]).concat([...behind]));
    const loop = source.loop ?? false;
    let clock = 0;
    let end = 0;

    const look = (looks: Record<string, string> | undefined, time: number, at: Path) => {
      const sides = Object.entries(looks ?? {}).flatMap(([group, name]) => (group.endsWith("*") ? ["L", "R"].map((side) => [group.slice(0, -1) + side, name]) : [[group, name]]));
      for (const [group, name] of sides) {
        const options = this.looks.get(group);
        if (this.loan && !options?.has(name)) continue;
        if (!options) this.stop([...at, group], `no looks called "${group}"${suggest(group, [...this.looks.keys()])}`);
        if (!options.has(name)) this.stop([...at, group], `"${group}" has no look called "${name}"${suggest(name, [...options.keys()])} It has ${[...options.keys()].join(", ")}`);
        const list = switches.get(group) ?? [];
        switches.set(group, [...list.filter(([t]) => t < time), [time, name]]);
        end = Math.max(end, time);
      }
    };
    look(source.look, 0, [...path, "look"]);

    const legs = this.limbs.filter((l) => this.rig.feet?.includes(this.parts[l.target].id));
    const play = (beat: Beat, i: number) => {
      const at: Path = [...path, "beats", i];
      this.fields(beat, at, "beat");
      const verb = beat.do === undefined ? undefined : VERBS[beat.do];
      if (beat.do !== undefined && !verb) this.stop([...at, "do"], `no verb called "${beat.do}"${suggest(beat.do, Object.keys(VERBS))} Verbs: ${Object.keys(VERBS).join(", ")}`);
      if (!verb && !beat.pose && beat.send === undefined && !beat.look) this.stop(at, 'needs a "do" verb, a "pose", or both');
      // A beat that only changes a look or tells the app something takes no time.
      if (beat.do === "start") this.checkSteps(beat.before, [...at, "before"], "start");
      if (beat.do === "stop") this.checkStop(beat, at);
      const takes = verb?.lasts?.({ foot: (part) => this.foot(this.index.get(part)!, at), steps: (id) => this.steps(id) }, beat, this.rig.feet ?? []);
      if (takes !== undefined && beat.for !== undefined) this.warn([...at, "for"], `"${beat.do}" takes as long as it takes, and ignores "for"`);
      const length = takes ?? beat.for ?? verb?.for ?? (beat.pose ? 0.3 : 0);
      if (!(length > 0) && (verb || beat.pose)) this.stop([...at, "for"], "must be a number of seconds above 0");
      const start = beat.at ?? clock;
      if (!(start >= 0)) this.stop([...at, "at"], "must be 0 or later");
      const mine = this.row(movers(beat));
      const line = mine.size ? mine : row;
      this.checkStagger(beat.stagger, line, at);
      const until = start + length;
      clock = until + Math.max(0, ...[...line.keys()].map((id) => wait(line, id, beat.stagger)));
      if (beat.send !== undefined) events.push({ t: round(start, 5), name: String(beat.send) });
      look(beat.look, start, [...at, "look"]);

      const own = this.trail(beat.lag, [...at, "lag"]);
      const late = (part: string) =>
        // Settling brings everything home together, and what follows a start begins when that is over, unless the beat itself says otherwise.
        (own.get(part) ?? (beat.do === "settle" || beat.do === "start" ? 0 : lags.get(part) ?? 0)) + wait(line, part, beat.stagger) + wait(row, part, source.stagger);
      const to = (name: string, from: number, until: number, value: number, ease?: SourceEase, unit?: number) => {
        for (const { prop, by } of this.expand(name, at, unit)) {
          const lag = late(prop.split(".")[0]);
          end = Math.max(end, loop ? until : until + lag);
          this.key(tracks, prop, from + lag, until + lag, value * by, ease ?? "inOut", at);
        }
      };
      const pose = () => {
        const reach = verb?.peak?.(start, until) ?? until;
        for (const [name, value] of Object.entries(beat.pose ?? {})) {
          const here = [...at, "pose", name];
          if (isColorProp(name)) {
            for (const prop of this.painted(name, here)) {
              const moved = [...tracks].filter(([p, keys]) => p.startsWith(`${prop}#`) && keys.at(-1)!.v !== 0).map(([p]) => p);
              const target = this.tints(prop, [value], here)[0]?.[0];
              for (const p of moved) if (p !== target) to(p, start, reach, 0, beat.ease);
              if (target) to(target, start, reach, 1, beat.ease);
            }
            continue;
          }
          this.expand(name, here);
          if (!Number.isFinite(value)) this.stop(here, "must be a number");
          to(name, start, reach, value as number, beat.ease);
        }
      };
      // A verb with a peak goes on after its pose is reached, so it has to know about the pose first.
      if (verb?.peak) pose();
      if (verb) {
        for (const field of ["amount", "height", "angle", "distance", "times"] as const)
          if (beat[field] !== undefined && !(field in verb.options))
            this.warn([...at, field], `"${beat.do}" ignores "${field}"${Object.keys(verb.options).length ? `. It takes ${Object.keys(verb.options).join(", ")}` : ""}`);
        if (beat.ease !== undefined && !beat.pose && !verb.eased) this.warn([...at, "ease"], `"${beat.do}" has an ease of its own and ignores this one`);
        const stage: Stage = {
          rig: this.rig,
          legs: legs.length ? legs.reduce((sum, l) => sum + l.lengths[0] + l.lengths[1], 0) / legs.length : 0,
          // Verbs measure this character themselves, so what they ask for is already in its size.
          to: (name, from, until, value, ease) => to(name, from, until, value, ease, 1),
          from: (names, time, value) => {
            const props = names.flatMap((name) => this.expand(name, at, 1).map((m) => m.prop));
            const moved = props.some((prop) => tracks.has(prop));
            for (const prop of props) {
              if (moved && !tracks.has(prop)) tracks.set(prop, [{ t: 0, v: this.rest(prop) }]);
              const keys = tracks.get(prop);
              if (keys) keys.push(makeKey(Math.max(time + late(prop.split(".")[0]), keys.at(-1)!.t + 1e-4), value, "hold"));
              else tracks.set(prop, [{ t: 0, v: value }]);
              placed.add(prop);
            }
          },
          now: (name) => {
            const [{ prop }] = this.expand(name, at, 1);
            return tracks.get(prop)?.at(-1)!.v ?? this.rest(prop);
          },
          // A count is a result, not something to put back.
          displaced: () => [...tracks].filter(([p, keys]) => !p.endsWith(".number") && Math.abs(keys.at(-1)!.v - this.rest(p)) > 1e-6).map(([p]) => p),
          rest: (p) => this.rest(p),
          lap: (p) => this.lap(p),
          outOfSight: (part, angle) => this.outOfSight(this.index.get(part)!, angle),
          foot: (part) => this.foot(this.index.get(part)!, at),
          steps: (id) => this.steps(id),
          slows: (time, ground) => this.slows.set(id, { ...ground, at: time }),
        };
        const options = { amount: 0, height: 0, angle: 0, distance: 0, times: 1, ...verb.options, ...defined(beat) };
        options.height *= this.loan?.scale ?? 1;
        options.distance *= this.loan?.scale ?? 1;
        for (const { parts, sign } of this.targets(beat, verb.needs, at)) verb.run(stage, { ...options, angle: options.angle * sign }, start, until, parts);
      }
      if (!verb?.peak) pose();
      if (beat.ease !== undefined) this.checkEase(beat.ease, [...at, "ease"]);
      end = Math.max(end, clock);
    };
    source.beats?.forEach(play);
    for (const keys of Object.values(source.tracks ?? {})) if (Array.isArray(keys)) for (const [t] of keys) end = Math.max(end, t);
    if (!loop && source.tracks) end += Math.max(0, ...[...row.keys()].map((id) => wait(row, id, source.stagger)), ...Object.keys(source.tracks).flatMap((name) => this.sides(name.split(".")[0], path).map(({ id }) => behind.get(id) ?? 0)));
    const half = source.duration ?? end;
    if (source.alternate) {
      clock = half;
      source.beats?.forEach((beat, i) => play(this.swapped(beat, half), i));
    }
    // A loop starts where it ends, so a beat can go from the last pose to the first one.
    if (loop) for (const [prop, keys] of tracks) if (!placed.has(prop) && !/\.(start|end|travel|number)$/.test(prop) && !this.comesRound(prop, keys)) keys[0].v = keys.at(-1)!.v;

    const raw = new Map<string, Key[]>();
    for (const turn of source.alternate ? [0, half] : [0]) {
      for (const [name, keys] of Object.entries(source.tracks ?? {})) {
        const at = [...path, "tracks", name];
        if (!Array.isArray(keys) || !keys.length) this.stop(at, "must be a list of [time, value, ease] keys");
        // A track longer than one half already says what happens in both.
        if (turn && keys.at(-1)![0] > half + 1e-6) continue;
        const [other, sign] = turn ? this.across(name) : [name, 1];
        const values = keys.map((k) => k[1]);
        const moves: [string, unknown[], number][] = isColorProp(name)
          ? this.painted(other, at).flatMap((prop) => this.tints(prop, values, at).map(([p, weights]): [string, unknown[], number] => [p, weights, 1]))
          : this.expand(other, at).map(({ prop, by }) => [prop, values, by * sign]);
        for (const [prop, list, by] of moves) {
          if (tracks.has(prop)) this.stop(at, `a beat in this motion already moves "${prop}"`);
          const before = raw.get(prop) ?? (turn ? [{ t: 0, v: this.rest(prop) }] : []);
          raw.set(prop, before.concat(keys.map(([t, , ease], k) => {
            const v = list[k] as number;
            if (!Number.isFinite(t) || !Number.isFinite(v)) this.stop([...at, k], "must be [time, value] or [time, value, ease]");
            if (k && t <= keys[k - 1][0]) this.stop([...at, k], "keys must be in time order");
            if (ease !== undefined) this.checkEase(ease, [...at, k, 2]);
            return makeKey(t + turn + wait(row, prop.split(".")[0], source.stagger) + (behind.get(prop.split(".")[0]) ?? 0), v * by, ease ?? "inOut");
          }).filter((k) => !before.length || k.t > before.at(-1)!.t + 1e-6)));
        }
      }
    }
    for (const [prop, keys] of raw) tracks.set(prop, keys);
    // The pose of a look is the character's own, in its own size, also while it borrows the motion.
    const loan = this.loan;
    this.loan = undefined;
    this.wear(switches, tracks, loop, path);
    this.loan = loan;

    const duration = round(source.alternate ? 2 * half : source.duration ?? (tracks.size ? Math.max(end, TICK) : end), 5);
    if (!(duration > 0)) this.stop(path, "has no beats or tracks");
    if (duration < end - 1e-4) this.warn([...path, "duration"], `cuts the motion short: it runs for ${round(end)}s`);
    const motion: Motion = {
      id, duration, loop, ...(events.length && { events }), ...(source.essential && { essential: true }),
      tracks: [...tracks].map(([prop, keys]) => {
        const slot = this.slot(prop, path);
        const base = this.base(prop);
        return { slot, keys: (loop ? wrap(keys, duration, this.comesRound(prop, keys)) : keys).map((k) => ({ ...k, t: round(k.t, 5), v: round(k.v - base, 5) })) };
      }),
    };
    this.loan = undefined;
    return motion;
  }

  /** Turns the looks a motion goes through into keys: what each one shows, and the pose that belongs to it. */
  private wear(switches: Map<string, [number, string][]>, tracks: Map<string, Key[]>, loop: boolean, path: Path) {
    for (const [group, list] of switches) {
      const options = this.looks.get(group)!;
      if (list[0][0] > 0) list.unshift([0, loop ? list.at(-1)![1] : [...options.keys()][0]]);
      const set = (prop: string, value: (look: { show: string[]; pose: Pose }) => number) => {
        const keys = list.map(([t, name]) => makeKey(t, value(options.get(name)!), "hold"));
        if (keys.some((k) => k.v !== this.rest(prop))) tracks.set(prop, keys);
      };
      const looks = [...options.values()];
      for (const id of new Set(looks.flatMap((l) => l.show))) {
        if (tracks.has(`${id}.opacity`)) this.stop(path, `"${id}" is shown and hidden by its look, so this motion can't move its opacity too`);
        set(`${id}.opacity`, (l) => (l.show.includes(id) ? this.full.get(id)! : 0));
      }
      for (const name of new Set(looks.flatMap((l) => Object.keys(l.pose)))) {
        const at = ["looks", group];
        if (isColorProp(name)) {
          for (const prop of this.painted(name, at))
            for (const [p] of this.tints(prop, looks.map((l) => l.pose[name]).filter((c) => c !== undefined), at))
              set(p, (l) => (l.pose[name] !== undefined && this.tints(prop, [l.pose[name]], at)[0]?.[0] === p ? 1 : 0));
          continue;
        }
        // The motion's own keys for the same property win.
        for (const { prop, by } of this.expand(name, at))
          if (!tracks.has(prop)) set(prop, (l) => (l.pose[name] === undefined ? this.rest(prop) : (l.pose[name] as number) * by));
      }
    }
  }

  /** How late each part is, given lags by name. Along a hose the lag grows from nothing at the root, and whatever hangs on its end is as late as the end. */
  private trail(lag: Record<string, number> | undefined, path: Path): Map<string, number> {
    const out = new Map<string, number>();
    for (const [name, seconds] of Object.entries(lag ?? {})) {
      for (const { id } of this.sides(name, [...path, name])) {
        const hose = this.hoses.get(id);
        if (!hose) {
          out.set(id, seconds);
          continue;
        }
        hose.joints.forEach((joint, k) => out.set(joint, (seconds * k) / hose.joints.length));
        for (const part of [hose.end, ...this.sources.filter((p) => p.parent === hose.end).map((p) => p.id)]) out.set(part, seconds);
      }
    }
    return out;
  }

  /** The same name on the other side, and whether its value changes sign there. */
  private across(name: string): [string, number] {
    const [id, prop] = name.split(".");
    if (id.endsWith("*")) return [name, 1];
    const other = id.replace(/[LR]$/, (s) => (s === "L" ? "R" : "L"));
    return [`${other !== id && (this.index.has(other) || !this.index.has(id)) ? other : id}${prop === undefined ? "" : `.${prop}`}`, isSided(prop) ? -1 : 1];
  }

  private swapped(beat: Beat, shift: number): Beat {
    const turn = beat.angle ?? VERBS[beat.do ?? ""]?.options.angle;
    return {
      ...beat,
      ...(beat.at !== undefined && { at: beat.at + shift }),
      ...(beat.part !== undefined && { part: this.across(beat.part)[0] }),
      ...(turn !== undefined && { angle: -turn }),
      ...(beat.look && { look: Object.fromEntries(Object.entries(beat.look).map(([group, name]) => [this.across(group)[0], name])) }),
      ...(beat.lag && { lag: Object.fromEntries(Object.entries(beat.lag).map(([name, v]) => [this.across(name)[0], v])) }),
      ...(beat.pose && { pose: Object.fromEntries(Object.entries(beat.pose).map(([name, v]) => {
        const [other, sign] = this.across(name);
        return [other, typeof v === "number" ? v * sign : v];
      })) }),
    };
  }

  /** The beat of a motion that walks or runs, in the size of this character. */
  private steps(id: string): Steps | undefined {
    const beat = this.src.motions?.[id]?.beats?.find((b) => b.do !== undefined && b.do in GAITS);
    if (!beat) return undefined;
    const { scale = 1 } = this.loans.get(id) ?? {};
    return { gait: beat.do as Steps["gait"], at: beat.at ?? 0, for: beat.for ?? VERBS[beat.do!].for, distance: (beat.distance ?? 0) * scale, height: (beat.height ?? 0) * scale };
  }

  private checkSteps(motion = "walk", path: Path, what: string) {
    if (!this.loan && !this.steps(motion)) this.stop(path, `"${motion}" is no motion that walks or runs, so there is nothing to ${what}`);
  }

  private checkStop({ after, foot }: Beat, path: Path) {
    if (this.loan) return;
    this.checkSteps(after, [...path, "after"], "stop");
    const { feet = [] } = this.rig;
    if (!feet.includes(foot!)) this.stop([...path, "foot"], `must be the foot that has just come down: ${feet.map((id) => `"${id}"`).join(", ")}`);
  }

  private targets(beat: Beat, needs: (keyof Rig)[], path: Path): { parts: string[]; sign: number }[] {
    if (beat.part !== undefined) {
      if (needs.length !== 1) this.stop([...path, "part"], `"${beat.do}" doesn't act on a single part`);
      return this.sides(beat.part, [...path, "part"]).map(({ id, sign }) => ({ parts: [id], sign }));
    }
    const parts: string[] = [];
    for (const role of needs) {
      const value = this.rig[role];
      if (!value?.length && this.loan) return [];
      if (!value?.length) this.stop([...path, "do"], `"${beat.do}" needs "rig": {"${role}": ...} to say which part is the ${role}`);
      parts.push(...(typeof value === "string" ? [value] : value));
    }
    if (beat.do === "trot" && this.rig.feet!.length !== 4) this.stop([...path, "do"], `"trot" takes four feet, and "rig" has ${this.rig.feet!.length}. Use "walk" or "run"`);
    return [{ parts, sign: 1 }];
  }

  private key(tracks: Map<string, Key[]>, prop: string, start: number, end: number, value: number, ease: SourceEase, path: Path) {
    const keys = tracks.get(prop) ?? [{ t: start, v: this.rest(prop) }];
    tracks.set(prop, keys);
    const last = keys.at(-1)!;
    if (last.t > start + 1e-6 && last.t >= end - 1e-6)
      this.stop(path, `moves "${prop}" while an earlier beat is still moving it until ${round(last.t)}s. Start this beat later, or shorten the earlier one. A settle moves everything listed before it, so to time a part yourself, list its beats after the settle and give them an "at"`);
    if (last.t < start - 1e-6) keys.push({ t: start, v: last.v });
    keys.push(makeKey(end, value, ease));
  }

  private checkEase(ease: SourceEase, path: Path) {
    if (typeof ease === "string" && !(ease in EASES)) this.stop(path, `no ease called "${ease}"${suggest(ease, Object.keys(EASES))} Eases: ${Object.keys(EASES).join(", ")}, a curve [x1, y1, x2, y2] or {"spring": 2}`);
    if (Array.isArray(ease) && !(ease.length === 4 && ease.every(Number.isFinite) && ease[0] >= 0 && ease[0] <= 1 && ease[2] >= 0 && ease[2] <= 1))
      this.stop(path, "a curve is [x1, y1, x2, y2] with x1 and x2 between 0 and 1");
    if (isObject(ease) && !((ease as { spring: number }).spring > 0)) this.stop(path, 'a spring is {"spring": number of wobbles}, above 0');
  }

  private rest(prop: string): number {
    const [part, name] = prop.split(".");
    return name === "scaleX" || name === "scaleY" || name === "end" || name === "driven" ? 1 : name === "opacity" ? this.parts[this.index.get(part)!].opacity : 0;
  }

  /** How much of a property brings its part back to where it was, or 0 if it never comes round. */
  private lap(prop: string): number {
    const [part, name] = prop.split(".");
    return name === "rotate" ? 360 : name === "travel" && this.parts[this.index.get(part)!].route?.closed ? 1 : 0;
  }

  private foot(i: number, path: Path): ReturnType<Stage["foot"]> {
    const under = (k: number): boolean => k >= 0 && (k === i || under(this.parts[k].parent));
    const sole = this.parts.flatMap(({ paths }, k) => (!paths || !under(k) ? [] : paths.flatMap((c) => {
      const pts = flatten(c.pts);
      return Array.from({ length: pts.length / 2 }, (_, n): Vec => [pts[n * 2] + this.pivots[k][0] - this.pivots[i][0], pts[n * 2 + 1] + this.pivots[k][1] - this.pivots[i][1]]);
    })));
    if (!sole.length) this.stop([...path, "do"], `"${this.parts[i].id}" has no shape, so there is no telling how it rolls over the ground`);
    const limb = this.limbs.find((l) => under(l.target));
    // One without a joint is never too short.
    if (!limb?.bend) return { sole };
    const from = (k: number): Vec => [this.pivots[k][0] - this.pivots[i][0], this.pivots[k][1] - this.pivots[i][1]];
    const lineage = (k: number): number[] => (k < 0 ? [] : [k, ...lineage(this.parts[k].parent)]);
    const [heel] = lineage(limb.target).slice(0, -lineage(i).length).toReversed();
    const above = lineage(this.parts[limb.upper].parent);
    const body = above.findIndex((k) => this.parts[k].id === this.rig.body);
    return {
      sole, hip: from(limb.upper), leg: limb.lengths[0] + limb.lengths[1],
      ...(heel !== undefined && { heel: { id: this.parts[heel].id, top: from(limb.target) } }),
      ...(body === 1 && { on: { id: this.parts[above[0]].id, at: from(above[0]) }, body: from(above[1]) }),
    };
  }

  /** How far a part has to go in a direction until none of it is on the canvas any more. */
  private outOfSight(part: number, angle: number): number {
    const under = (i: number): boolean => i >= 0 && (i === part || under(this.parts[i].parent));
    const drawn = this.parts.flatMap(({ paths, skin, fill, stroke }, i) => {
      if (!paths || !(fill || stroke) || !under(i)) return [];
      const box = bounds(paths.map((c) => c.pts));
      const [[x, y], pen] = [skin ? [0, 0] : this.pivots[i], (stroke?.width ?? 0) / 2];
      return [[box.minX + x - pen, box.minY + y - pen, box.maxX + x + pen, box.maxY + y + pen]];
    });
    const [dx, dy] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)].map((v) => round(v, 6));
    const [w, h] = this.src.size;
    const leave = (d: number, low: (b: number[]) => number, high: (b: number[]) => number, size: number) =>
      d > 0 ? Math.max(...drawn.map((b) => (size - low(b)) / d)) : d < 0 ? Math.max(...drawn.map((b) => high(b) / -d)) : Infinity;
    // A little further, for whatever leans or bobs on the way.
    return Math.max(0, Math.min(leave(dx, (b) => b[0], (b) => b[2], w), leave(dy, (b) => b[1], (b) => b[3], h))) + Math.max(w, h) * 0.02;
  }

  /** Whether a part goes all the way round, and so ends where it began. */
  private comesRound(prop: string, keys: Key[]): boolean {
    const rounds = (keys.at(-1)!.v - keys[0].v) / (this.lap(prop) || Infinity);
    return Math.round(rounds) !== 0 && Math.abs(rounds - Math.round(rounds)) < 1e-8;
  }

  /** What players add to a property by themselves. The document stores distances from it. */
  private base(prop: string): number {
    const { prop: code } = this.slots[this.slot(prop, [])];
    return code === OPACITY || code === END ? this.rest(prop) : 0;
  }

  /**
   * A color can't be added to another, so each one a part turns into has a weight of its own.
   * Lists those weights for a series of colors. The part's own color is all of them at 0.
   */
  private tints(prop: string, colors: unknown[], path: Path): [prop: string, weights: number[]][] {
    const [id, of] = prop.split(".") as [string, "fill" | "stroke"];
    const part = this.parts[this.part(id, path)];
    const own = of === "fill" ? part.fill?.color ?? part.fill : part.stroke?.color;
    if (!own) this.stop(path, `"${id}" has no ${of} to change the color of`);
    const full = (color: string) => (color.length === 7 ? `${color}ff` : color);
    const values = colors.map((c) => full(this.color(c as string, path)));
    return [...new Set(values)].filter((c) => typeof own !== "string" || c !== full(own)).map((c) => [`${prop}${c}`, values.map((v) => (v === c ? 1 : 0))]);
  }

  /** Every numbered part among these names, with its place among its likes. */
  private row(names: string[]): Row {
    const row: Row = new Map();
    for (const name of names) {
      const [part] = name.split(".");
      if (part.endsWith("#")) numbered(part, this.index.keys()).forEach((id, place, all) => row.set(id, { place, of: all.length }));
    }
    return row;
  }

  private checkStagger(stagger: number | undefined, row: Row, path: Path) {
    if (stagger === undefined) return;
    if (!Number.isFinite(stagger)) this.stop([...path, "stagger"], "must be a number");
    if (!row.size && !this.loan) this.stop([...path, "stagger"], 'needs numbered parts to take turns. Call them "dot1", "dot2" and so on, and name them all at once with "dot#"');
  }

  /** The parts a name stands for. "hand*" is both hands, and "dot#" every numbered dot. */
  private sides(name: string, path: Path): { id: string; sign: number }[] {
    if (name.endsWith("#")) {
      const ids = numbered(name, this.index.keys());
      if (!ids.length && !this.loan) this.stop(path, `no parts called "${name.slice(0, -1)}1", "${name.slice(0, -1)}2" and so on`);
      return ids.map((id) => ({ id, sign: 1 }));
    }
    const ids = name.endsWith("*") ? ["L", "R"].map((side) => name.slice(0, -1) + side) : [name];
    const found = ids.filter((id) => this.index.has(id));
    if (!found.length && !this.loan) this.part(ids[0], path);
    return found.map((id) => ({ id, sign: name.endsWith("*") && id.endsWith("R") ? -1 : 1 }));
  }

  /** Which fills or strokes a name stands for. */
  private painted(name: string, path: Path): string[] {
    const [id, of] = name.split(".");
    return this.sides(id, path).map((s) => `${s.id}.${of}`);
  }

  /** Every fill and stroke that is written as this color. */
  private paintedIn(color: string, path: Path): string[] {
    this.color(color, path);
    const same = (paint?: unknown) => typeof paint === "string" && paint.toLowerCase() === color.toLowerCase();
    const blended = this.sources.filter((p) => [p.fill, p.stroke?.color].some((paint) => isObject(paint) && (paint as { stops: [number, string][] }).stops.some(([, c]) => same(c))));
    if (blended.length) this.warn(path, `doesn't change ${color} in the gradient of ${blended.map((p) => `"${p.id}"`).join(", ")}. Lay the same shape over it in the other colors, and fade that in`);
    const found = this.sources.flatMap((p) => [...(same(p.fill) ? [`${p.id}.fill`] : []), ...(same(p.stroke?.color) ? [`${p.id}.stroke`] : [])]);
    if (!found.length && !blended.length) this.stop(path, `no part has the color ${color}`);
    return found;
  }

  /** The properties a name stands for: both sides of "hand*", both scales of "scale", and every joint of a hose. */
  private expand(name: string, path: Path, unit?: number): Move[] {
    const [part, prop, extra] = String(name).split(".");
    if (!prop || extra !== undefined) this.stop(path, `"${name}" should look like "part.property", for example "head.rotate"`);
    return this.sides(part, path).flatMap(({ id, sign }): Move[] => {
      const by = (isSided(prop) ? sign : 1) * (prop === "x" || prop === "y" ? unit ?? (this.loan ? far(this.loan, id) : 1) : turn(this.loan, id, prop));
      const hose = this.hoses.get(id);
      if (hose && prop === "curl") return hose.joints.slice(1).map((joint, k) => ({ prop: `${joint}.rotate`, by: by * hose.share[k] }));
      if (hose && prop === "stretch")
        return [...hose.joints.slice(1), hose.end].flatMap((joint, k) => ["x", "y"].map((axis, n) => ({ prop: `${joint}.${axis}`, by: by * (hose.points[k + 1][n] - hose.points[k][n]) })));
      const target = hose && /^(x|y|rotate|scale[XY]?|opacity|travel|driven)$/.test(prop) ? hose.joints[0] : id;
      if (this.loan && !prop.includes("#") && prop !== "scale" && !PROPS.includes(prop) && !this.morphNames[this.index.get(target)!].includes(prop)) return [];
      const moves = prop === "scale" ? [{ prop: `${target}.scaleX`, by }, { prop: `${target}.scaleY`, by }] : [{ prop: `${target}.${prop}`, by }];
      for (const m of moves) this.slot(m.prop, path);
      return moves;
    });
  }

  /** A part and everything it is in. */
  private lineage(part: number): number[] {
    return part < 0 ? [] : [part, ...this.lineage(this.parts[part].parent)];
  }

  private slot(name: string, path: Path): number {
    const [id, prop, extra] = String(name).split(".");
    if (!prop || extra !== undefined) this.stop(path, `"${name}" should look like "part.property", for example "head.rotate"`);
    const part = this.part(id, path);
    if (this.sources[part].limb && !prop.includes("#")) this.stop(path, `"${id}" is a limb and follows its ends. Move "${this.sources[part].limb!.to}" or the limb's parent instead`);
    const morph = this.morphNames[part].indexOf(prop);
    const [kind, color] = prop.split("#");
    let code = morph >= 0 ? MORPH + morph : PROPS.indexOf(prop);
    if (color !== undefined) {
      const tints = (this.parts[part].tints ??= []);
      let k = tints.findIndex((t) => t.of === kind && t.color === `#${color}`);
      if (k < 0) k = tints.push({ of: kind as "fill" | "stroke", color: `#${color}` }) - 1;
      code = MORPH + this.morphNames[part].length + k;
    } else if ((prop === "start" || prop === "end") && !this.sources[part].stroke) this.stop(path, `"${id}" has no stroke, and "${prop}" is about how much of a stroke is drawn`);
    else if (code === TRAVEL && !this.sources[part].route) this.stop(path, `"${id}" has no "route" to travel along. Give the part one: {"path": SVG path data}`);
    else if (code === NUMBER && !(this.parts[part].text && names(this.parts[part].text).includes("number"))) this.stop(path, `"${id}" shows no number. Give it a "text" with {number} in its "value"`);
    if (code < 0) {
      const known = [...PROPS.filter((p) => (p !== "travel" || this.sources[part].route) && (p !== "number" || this.sources[part].text)), "scale", ...(["fill", "stroke"] as const).filter((of) => this.sources[part][of]), ...(this.hoses.has(id) ? ["curl", "stretch"] : []), ...this.morphNames[part]];
      this.stop(path, `"${id}" has no property "${prop}"${suggest(prop, known)} It has ${known.join(", ")}`);
    }
    const found = this.slots.findIndex((s) => s.part === part && s.prop === code);
    return found >= 0 ? found : this.slots.push({ part, prop: code }) - 1;
  }

  // State machine

  private layer(id: string): Doc["layers"][number] {
    const layer = this.src.layers![id];
    const path: Path = ["layers", id];
    this.fields(layer, path, "layer");
    const { start, states } = layer;
    if (!isObject(states)) this.stop([...path, "states"], "must be an object of states");
    if (start === undefined) this.stop(path, 'needs a "start": the state to begin in');
    const names = Object.keys(states);
    const state = (name: string, at: Path) => {
      const i = names.indexOf(name);
      if (i < 0) this.stop(at, `no state called "${name}" in this layer${suggest(name, names)}`);
      return i;
    };
    const on = (map: Record<string, string> | undefined, at: Path) =>
      Object.entries(map ?? {}).map(([input, to]) => {
        this.input(input, [...at, input], "trigger");
        return { input, to: state(to, [...at, input]) };
      });
    const conditions = (list: SourceCondition[] | undefined, at: Path, motion?: string) =>
      (list ?? []).map((w, i): Condition => {
        const here = [...at, "when", i];
        this.fields(w, here, "when");
        const moments = w.at === undefined ? undefined : this.moments(w.at, motion, [...here, "at"]);
        const [other, there] = String(w.input).split(".");
        if (there !== undefined && !(w.input in (this.src.inputs ?? {}))) {
          const states = Object.keys(this.src.layers?.[other]?.states ?? {});
          if (!this.src.layers?.[other]) this.stop([...here, "input"], `no layer called "${other}"${suggest(other, this.layerIds)}`);
          if (!states.includes(there)) this.stop([...here, "input"], `the layer "${other}" has no state called "${there}"${suggest(there, states)}`);
          if (typeof w.is !== "boolean" || [w.above, w.below, w.rises, w.falls].some((v) => v !== undefined)) this.stop(here, `"${w.input}" is true while "${other}" is in that state, so it needs "is": true or false, and nothing else`);
          return { input: w.input, is: Number(w.is), ...(moments && { at: moments }), state: [this.layerIds.indexOf(other), states.indexOf(there)], to: state(w.to, [...here, "to"]) };
        }
        this.input(w.input, [...here, "input"]);
        const { is, above, below, rises, falls } = w;
        if ([is, above, below, rises, falls].every((v) => v === undefined)) this.stop(here, 'needs "is", "above", "below", "rises" or "falls"');
        if (is !== undefined && (above !== undefined || below !== undefined)) this.stop(here, '"is" already says which value, so leave out "above" and "below"');
        if (is !== undefined && typeof is !== typeof this.src.inputs![w.input]) this.stop([...here, "is"], `must be ${typeof this.src.inputs![w.input] === "number" ? "a number" : "true or false"}, like "${w.input}" itself`);
        for (const [name, v] of Object.entries({ above, below })) if (v !== undefined && !Number.isFinite(v)) this.stop([...here, name], "must be a number");
        for (const [name, v] of Object.entries({ rises, falls })) if (v !== undefined && v !== true) this.stop([...here, name], "can only be true. Leave it out otherwise");
        if (rises && falls) this.stop(here, 'can\'t rise and fall at once. Write one condition for each');
        return JSON.parse(JSON.stringify({ input: w.input, is: is === undefined ? is : Number(is), above, below, rises, falls, at: moments, to: state(w.to, [...here, "to"]) }));
      });
    const always = conditions(layer.when, path);
    always.forEach(({ to, rises, falls }, i) => {
      const { then } = states[names[to]];
      if (then !== undefined && !rises && !falls) this.warn([...path, "when", i], `"${names[to]}" moves on to "${then}" by itself, and this brings it straight back for as long as it holds. Leave out the "then", or use a trigger`);
    });
    const motions = Object.keys(this.src.motions ?? {});
    return {
      id,
      start: state(start, [...path, "start"]),
      on: on(layer.on, [...path, "on"]),
      states: names.map((name) => {
        const s = states[name];
        const at = [...path, "states", name];
        this.fields(s, at, "state");
        const motion = s.motion === undefined ? -1 : motions.indexOf(s.motion);
        if (s.motion !== undefined && motion < 0) this.stop([...at, "motion"], `no motion called "${s.motion}"${suggest(s.motion, motions)}`);
        if (s.then !== undefined && this.src.motions?.[s.motion ?? ""]?.loop) this.warn([...at, "then"], `leaves after one cycle although "${s.motion}" loops`);
        if (s.speed !== undefined && !Number.isFinite(s.speed)) this.stop([...at, "speed"], "must be a number: 1 is as it was made, 2 twice as fast, -1 backwards, 0 stands still");
        if (s.speed !== undefined && motion < 0) this.stop([...at, "speed"], 'needs a "motion"');
        if (s.speed === 0 && s.then !== undefined) this.warn([...at, "then"], "never comes, because the motion stands still");
        return {
          id: name,
          motion,
          then: s.then === undefined ? -1 : state(s.then, [...at, "then"]),
          fade: s.fade ?? DEFAULT_FADE,
          ...(s.speed !== undefined && s.speed !== 1 && { speed: s.speed }),
          on: on(s.on, [...at, "on"]),
          when: [...conditions(s.when, at, s.motion), ...always],
        };
      }),
    };
  }

  /** The layers, each after those whose states it goes by, so that they change in the same step. */
  private inOrder(layers: NonNullable<Source["layers"]>): string[] {
    const out = new Set<string>();
    const seen = new Set<string>();
    const visit = (id: string) => {
      if (seen.has(id) || !layers[id]) return;
      seen.add(id);
      for (const { when } of [layers[id], ...Object.values(layers[id].states ?? {})]) for (const w of when ?? []) visit(String(w.input).split(".")[0]);
      out.add(id);
    };
    Object.keys(layers).forEach(visit);
    return [...out];
  }

  /** When a condition may act: at these times of its motion, or where that puts down a foot. */
  private moments(at: NonNullable<SourceCondition["at"]>, motion: string | undefined, path: Path): number[] {
    if (motion === undefined) this.stop(path, 'is a time in the motion of the state, so that needs a "motion"');
    if (typeof at !== "string") {
      const times = [at].flat();
      if (!times.length || !times.every((t) => Number.isFinite(t) && t >= 0)) this.stop(path, "must be seconds into the motion, one or a list, or the name of a foot");
      return times;
    }
    const { feet = [] } = this.rig;
    const steps = this.steps(motion);
    if (!steps || !feet.includes(at)) this.stop(path, steps ? `no foot called "${at}"${suggest(at, feet)}` : `"${motion}" neither walks nor runs, so no foot comes down in it. Say when in seconds`);
    return [round(lands(steps, feet, at), 5)];
  }

  private tap(part: number, does: SourceTap, path: Path, own?: number): Doc["taps"] {
    const { inputs = {} } = this.src;
    if (typeof does === "string") {
      this.input(does, path);
      if (typeof inputs[does] === "number") this.stop(path, `"${does}" is a number, so say which one: {"${does}": 1}`);
      return [[part, does]];
    }
    if (!isObject(does) || !Object.keys(does).length) this.stop(path, 'must be the name of a trigger or a true/false input, or values to set, such as {"open": true}');
    return Object.entries(does).map(([name, given]) => {
      const at = [...path, name];
      if (given === "#" && own === undefined) this.stop(at, `"#" is a part's own number, so it needs a name that ends in #, such as "star#"`);
      const value = given === "#" ? own : given;
      this.input(name, at);
      if (inputs[name] === "trigger") {
        if (given !== true) this.stop(at, `"${name}" is a trigger and has no value. To fire it together with the others, write "${name}": true`);
        return [part, name];
      }
      if (typeof value !== typeof inputs[name]) this.stop(at, `must be ${typeof inputs[name] === "number" ? "a number" : "true or false"}, like "${name}" itself`);
      return [part, name, Number(value)];
    });
  }

  private input(name: string, path: Path, type?: string) {
    const { inputs = {} } = this.src;
    if (!(name in inputs)) this.stop(path, `no input called "${name}"${suggest(name, Object.keys(inputs))} Declare it under "inputs"`);
    const words = typeof inputs[name] === "string" && inputs[name] !== "trigger";
    if (type === "shown") {
      if (!words && typeof inputs[name] !== "number") this.stop(path, `"${name}" is ${inputs[name] === "trigger" ? "a trigger" : "true or false"}, and a text can only show words or a number`);
    } else if (words) this.stop(path, `"${name}" is words for a text to show ("${inputs[name]}"). Something that happens is a "trigger"`);
    if (type === "trigger" && inputs[name] !== "trigger") this.stop(path, `"${name}" must be a trigger to be used here`);
    if (type === "number" && typeof inputs[name] !== "number") this.stop(path, `"${name}" must be a number to be used here`);
  }

  // Reporting

  private part(id: string, path: Path): number {
    const i = this.index.get(id);
    if (i === undefined) {
      const names = [...this.index.keys()].filter((n) => !n.includes(":"));
      this.stop(path, `no part called "${id}"${suggest(id, names)}`);
    }
    return i;
  }

  private fields(value: object, path: Path, kind: keyof typeof FIELDS) {
    if (!isObject(value)) this.stop(path, "must be an object");
    const known = FIELDS[kind].split(" ");
    for (const key of Object.keys(value))
      if (!known.includes(key)) this.error([...path, key], `unknown field "${key}"${suggest(key, known)} A ${kind} can have ${known.join(", ")}`);
  }

  private error(path: Path, message: string) {
    this.problems.push({ level: "error", path, message: this.loan ? `in "${this.loan.from}": ${message}` : message });
  }

  private warn(path: Path, message: string) {
    this.problems.push({ level: "warning", path, message });
  }

  private stop(path: Path, message: string): never {
    this.error(path, message);
    throw new Stop();
  }
}

function makeKey(t: number, v: number, ease: SourceEase): Key {
  const e = resolveEase(ease);
  return e ? { t, v, e: e.map((n) => round(n, 5)) } : { t, v };
}

/**
 * Moves the end of a loop that runs past `duration`, because its part trails behind, to the start of the next round.
 * What comes round again there goes on from where it was. Anything else goes back to its first value at once.
 */
function wrap(keys: Key[], duration: number, round: boolean): Key[] {
  const over = keys.findIndex((k) => k.t > duration + 1e-6);
  if (over < 1) return keys;
  const STEP = 1 / 60;
  const from = keys[over - 1].t;
  const times = Array.from({ length: Math.ceil((keys.at(-1)!.t - from) / STEP) }, (_, k) => from + (k + 1) * STEP).concat(duration, keys.at(-1)!.t).sort((a, b) => a - b);
  const straight = times.filter((t, k) => t <= keys.at(-1)!.t && (!k || t - times[k - 1] > 1e-6)).map((t): Key => ({ t, v: sample(keys, t) }));
  const gap = keys.at(-1)!.v - keys[0].v;
  const carried = straight.filter((k) => k.t >= duration - 1e-9).map((k): Key => ({ t: Math.max(0, k.t - duration), v: k.v - (round ? gap : 0) }));
  if (!round && Math.abs(gap) > 1e-6) carried.push({ t: Math.max(keys[0].t, carried.at(-1)!.t) + 1e-4, v: keys[0].v, e: [] });
  return [...carried, ...keys.slice(0, over).filter((k) => k.t > carried.at(-1)!.t + 1e-6), ...straight.filter((k) => k.t <= duration + 1e-9)];
}

/** The parts and properties that a beat names. */
const movers = (beat: Beat) => (isObject(beat) ? [...Object.keys(beat.pose ?? {}), ...(typeof beat.part === "string" ? [beat.part] : [])] : []);

/** Properties that point the other way on the other side of a character. */
const isSided = (prop: string) => prop === "x" || prop === "rotate" || prop === "curl" || prop === "turnX";
const defined = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
type Bones = NonNullable<SourcePart["bones"]>;
const named = (bones: Bones) => (Array.isArray(bones) ? bones : Object.keys(bones));
const renamed = (bones: Bones, name: (id: string) => string): Bones => (Array.isArray(bones) ? bones.map(name) : Object.fromEntries(Object.entries(bones).map(([id, share]) => [name(id), share])));
const isAlong = (shape: unknown): shape is Along => isObject(shape) && "along" in shape;
const isColorProp = (prop: string) => /\.(fill|stroke)$/.test(prop);
const isVec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
const round = (v: number, digits = 3) => Number(v.toFixed(digits)) + 0;

function suggest(name: string, known: string[]): string {
  const distance = (a: string, b: string) => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };
  const best = known.map((k) => [distance(String(name).toLowerCase(), k.toLowerCase()), k] as const).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.max(2, Math.ceil(String(name).length / 3)) ? `. Did you mean "${best[1]}"?` : ".";
}
