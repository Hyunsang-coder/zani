import { END, MORPH, OPACITY } from "./doc.ts";
import type { Condition, Doc, Key, Limb, Motion, Paint, Part } from "./doc.ts";
import { bounds, ellipse, limbCurve, parsePath, rect, subdivide } from "./path.ts";
import type { Contour } from "./path.ts";
import type { Beat, Path, Problem, Shape, Source, SourceEase, SourcePaint, SourcePart, Vec } from "./source.ts";
import { EASES, VERBS, resolveEase } from "./verbs.ts";
import type { Stage } from "./verbs.ts";

const PROPS = ["x", "y", "rotate", "scaleX", "scaleY", "opacity", "start", "end"];
const DEFAULT_FADE = 0.14;
/** One tick: how long a motion lasts when it is only a pose to rest in. */
const STILL = 1 / 120;

const FIELDS = {
  file: "limber name size colors parts rig motions inputs layers drives taps",
  part: "id parent pivot tip offset shape evenOdd fill stroke opacity clip morphs bones limb jiggle",
  stroke: "color width cap join",
  limb: "from to bend slack",
  jiggle: "stiffness damping amount limit",
  rig: "root body eyes feet shadow",
  motion: "loop duration beats tracks essential",
  beat: "do pose at for ease lag part amount height angle times send",
  layer: "start states on",
  state: "motion then fade on when",
  when: "input is above below to",
  drive: "input move from to smooth",
};

class Stop extends Error {}

/**
 * Turns a source file into the document players read. Every mistake is reported
 * with its place in the file, and `doc` is null if any of them is an error.
 */
export function compile(source: unknown): { doc: Doc | null; problems: Problem[] } {
  const compiler = new Compiler(source as Source);
  let doc: Doc | null = null;
  try {
    doc = compiler.run();
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
  }
  const { problems } = compiler;
  return { doc: problems.some((p) => p.level === "error") ? null : doc, problems };
}

class Compiler {
  problems: Problem[] = [];
  private src: Source;
  private sources: SourcePart[] = [];
  private paths: Path[] = [];
  private index = new Map<string, number>();
  private parts: Part[] = [];
  private pivots: Vec[] = [];
  private shifts: Vec[] = [];
  private order: number[] = [];
  private limbs: Limb[] = [];
  private morphNames: string[][] = [];
  private slots: { part: number; prop: number }[] = [];

  constructor(src: Source) {
    this.src = src;
  }

  run(): Doc {
    const { src } = this;
    if (!isObject(src)) this.stop([], "the file must be a JSON object");
    this.fields(src, [], "file");
    if (src.limber !== 1) this.error(["limber"], 'must be 1, the format version: "limber": 1');
    if (typeof src.name !== "string") this.error(["name"], "must be a string");
    if (!isVec(src.size)) this.error(["size"], "must be [width, height]");
    if (!Array.isArray(src.parts) || !src.parts.length) this.stop(["parts"], "must be a non-empty array of parts");
    this.collectParts();
    this.placeParts();
    this.sources.forEach((_, i) => this.buildPart(i));
    this.checkRig();
    if (this.problems.some((p) => p.level === "error")) throw new Stop();

    const motions = Object.entries(src.motions ?? {}).map(([id, m]) => this.motion(id, m));
    const inputs = Object.entries(src.inputs ?? {}).map(([id, value]) => {
      if (value !== "trigger" && typeof value !== "boolean" && typeof value !== "number")
        this.error(["inputs", id], 'must be "trigger", true/false, or a starting number');
      const type = value === "trigger" ? "trigger" : typeof value === "boolean" ? "boolean" : "number";
      return { id, type, value: value === "trigger" ? 0 : Number(value) } as const;
    });
    const layers = Object.keys(src.layers ?? {}).map((id) => this.layer(id));
    const drives = (src.drives ?? []).flatMap((d, i) => {
      const path = ["drives", i];
      this.fields(d, path, "drive");
      this.input(d.input, [...path, "input"], "number");
      if (!isVec(d.from) || d.from[0] === d.from[1]) this.stop([...path, "from"], "must be two different numbers: the input range");
      const move = String(d.move);
      const drive = (prop: string, to: Vec) => {
        const base = this.base(prop);
        return { input: d.input, slot: this.slot(prop, [...path, "move"]), from: d.from, to: [to[0] - base, to[1] - base] as Vec, smooth: d.smooth ?? 0.2 };
      };
      if (isColorProp(move)) {
        if (!Array.isArray(d.to) || d.to.length !== 2) this.stop([...path, "to"], "must be two colors");
        return this.tints(move, d.to, [...path, "to"]).map(([prop, to]) => drive(prop, to as Vec));
      }
      if (!isVec(d.to)) this.stop([...path, "to"], "must be two numbers: the property range");
      return this.expand(move, [...path, "move"]).map((prop) => drive(prop, d.to as Vec));
    });
    const taps = Object.entries(src.taps ?? {}).map(([part, input]): [number, string] => {
      this.input(input, ["taps", part], "trigger");
      return [this.part(part, ["taps", part]), input];
    });
    return {
      limber: 1, name: src.name, size: src.size, parts: this.parts, order: this.order, limbs: this.limbs,
      slots: this.slots, motions, inputs, layers, drives, taps,
    };
  }

  // Parts

  private collectParts() {
    const add = (part: SourcePart, path: Path) => {
      if (this.index.has(part.id)) this.error([...path, "id"], `another part is already called "${part.id}"`);
      this.index.set(part.id, this.sources.length);
      this.sources.push(part);
      this.paths.push(path);
    };
    this.src.parts.forEach((part, i) => {
      const path = ["parts", i];
      if (!isObject(part)) this.stop(path, "must be an object");
      this.fields(part, path, "part");
      if (typeof part.id !== "string" || !/^[\w-]+$/.test(part.id))
        this.stop([...path, "id"], "every part needs an id made of letters, digits, - or _");
      if (part.limb) {
        // A limb is drawn over two hidden bones. They come first so the drawn part can refer to them.
        this.fields(part.limb, [...path, "limb"], "limb");
        if (!isVec(part.limb.from)) this.stop([...path, "limb", "from"], "must be [x, y]: where the limb joins its parent");
        add({ id: `${part.id}:upper`, parent: part.parent, pivot: part.limb.from }, path);
        add({ id: `${part.id}:lower`, parent: part.parent, pivot: part.limb.from }, path);
      }
      add(part, path);
    });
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
      let pivot = part.pivot;
      if (!pivot && part.shape !== undefined) {
        const box = bounds(this.shape(part.shape, [...this.paths[i], "shape"]).map((c) => c.pts));
        pivot = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
      }
      this.pivots[i] = pivot ? [pivot[0] + this.shifts[i][0], pivot[1] + this.shifts[i][1]] : inherited;
      this.order.push(i);
    };
    this.sources.forEach((_, i) => place(i));
  }

  private buildPart(i: number) {
    const part = this.sources[i];
    const path = this.paths[i];
    const parent = part.parent === undefined ? -1 : this.index.get(part.parent)!;
    const pivot = this.pivots[i];
    const from = parent < 0 ? [0, 0] : this.pivots[parent];
    const out: Part = { id: part.id, parent, x: round(pivot[0] - from[0]), y: round(pivot[1] - from[1]), opacity: part.opacity ?? 1 };
    this.parts[i] = out;
    this.morphNames[i] = Object.keys(part.morphs ?? {});

    let bones = part.bones?.map((id, k) => this.part(id, [...path, "bones", k]));
    let contours = part.shape === undefined ? undefined : this.shape(part.shape, [...path, "shape"]);
    if (part.limb) {
      const curve = this.limb(i, part.limb, path);
      if (contours) bones = [i - 2, i - 1];
      else {
        out.limb = this.limbs.length - 1;
        out.paths = [{ closed: false, pts: curve.map((v) => round(v)) }];
        if (part.fill || !part.stroke) this.error(path, `limb "${part.id}" is drawn as a line, so it needs a "stroke" and no "fill". Give it a "shape" to use your own artwork`);
      }
    }
    if (part.bones && !contours) this.error([...path, "bones"], "only a part with a shape can bend along bones");
    if (contours && !part.fill && !part.stroke) this.error(path, `"${part.id}" has a shape but no fill or stroke, so it would be invisible`);
    if (!out.paths && !contours && (part.fill || part.stroke)) this.error(path, `"${part.id}" has a fill or stroke but no shape`);
    if (!contours && part.morphs) this.error([...path, "morphs"], "only a part with a shape can morph");

    if (contours) {
      const shift = this.shifts[i];
      const origin = bones ? [-shift[0], -shift[1]] : [pivot[0] - shift[0], pivot[1] - shift[1]];
      const place = (c: Contour) => ({ closed: c.closed, pts: c.pts.map((v, k) => round(v - origin[k % 2])) });
      const refine = (c: Contour) => (bones ? subdivide(c, 4) : c);
      out.paths = contours.map((c) => place(refine(c)));
      out.morphs = part.morphs && this.morphNames[i].map((name) => this.morph(part, name, contours!, path).map((c, n) => {
        const target = place(refine(c));
        return target.pts.map((v, k) => round(v - out.paths![n].pts[k]));
      }));
      if (bones) out.skin = { bones, weights: this.weights(bones, out.paths, path) };
      if (part.evenOdd) out.evenOdd = true;
    }
    if (part.fill) out.fill = this.paint(part.fill, i, [...path, "fill"]);
    if (part.stroke) {
      this.fields(part.stroke, [...path, "stroke"], "stroke");
      if (!(part.stroke.width > 0)) this.error([...path, "stroke", "width"], "must be a number above 0");
      out.stroke = {
        color: this.color(part.stroke.color, [...path, "stroke", "color"]), width: part.stroke.width,
        cap: part.stroke.cap ?? "round", join: part.stroke.join ?? "round",
      };
    }
    if (part.clip !== undefined) {
      out.clip = this.part(part.clip, [...path, "clip"]);
      if (this.sources[out.clip].shape === undefined) this.error([...path, "clip"], `"${part.clip}" has no shape to clip to`);
    }
    if (part.jiggle) {
      const settings = part.jiggle === true ? {} : part.jiggle;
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
        stiffness: settings.stiffness ?? 180, damping: settings.damping ?? 9, amount: settings.amount ?? 0.5,
        limit: settings.limit ?? 30, length: round(Math.hypot(dx, dy)), angle: round(Math.atan2(dy, dx), 6),
      };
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
    if (bend !== 1 && bend !== -1) this.stop([...path, "limb", "bend"], "must be 1 or -1: which side the joint bends to");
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

  /** Each point follows the bones nearest to it, blending smoothly around the joints. */
  private weights(bones: number[], contours: Contour[], path: Path): number[][] {
    const segments = bones.map((bone) => {
      const child = bones.find((b) => this.sources[b].parent === this.sources[bone].id);
      const shift = this.sources[bone].id.includes(":") ? [0, 0] : this.shifts[bone];
      const tip = this.sources[bone].tip;
      const end = child !== undefined ? this.pivots[child] : tip && [tip[0] + shift[0], tip[1] + shift[1]];
      if (!end) this.stop([...path, "bones"], `bone "${this.sources[bone].id}" needs a "tip": where the bone ends`);
      return [...this.pivots[bone], ...end];
    });
    return contours.map(({ pts }) => {
      const out: number[] = [];
      for (let k = 0; k < pts.length; k += 2) {
        // Handles take their anchor's weights, so a smooth join stays smooth when it bends.
        const anchor = k + [0, -2, 2][(k / 2) % 3];
        const [x, y] = [pts[anchor], pts[anchor + 1]];
        const near = segments.map(([ax, ay, bx, by]) => {
          const length = (bx - ax) ** 2 + (by - ay) ** 2;
          const u = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length));
          const gap = (x - ax - u * (bx - ax)) ** 2 + (y - ay - u * (by - ay)) ** 2;
          return 1 / (gap + 0.02 * length) ** 2;
        });
        const total = near.reduce((a, b) => a + b, 0);
        out.push(...near.map((w) => round(w / total, 5)));
      }
      return out;
    });
  }

  private morph(part: SourcePart, name: string, base: Contour[], path: Path): Contour[] {
    const at = [...path, "morphs", name];
    if (PROPS.includes(name) || name === "scale") this.error(at, `"${name}" is already the name of a property`);
    const target = this.shape(part.morphs![name], at);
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
    this.stop(path, 'must be SVG path data, {"ellipse": [cx, cy, rx, ry]} or {"rect": [x, y, width, height, radius]}');
  }

  private paint(paint: SourcePaint, i: number, path: Path): Paint {
    if (typeof paint === "string") return { color: this.color(paint, path) };
    const local = (p: Vec): Vec => [round(p[0] + this.shifts[i][0] - this.pivots[i][0]), round(p[1] + this.shifts[i][1] - this.pivots[i][1])];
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
    const { rig } = this.src;
    if (!rig) return;
    this.fields(rig, ["rig"], "rig");
    for (const role of ["root", "body", "shadow"] as const) if (rig[role] !== undefined) this.part(rig[role], ["rig", role]);
    for (const role of ["eyes", "feet"] as const) rig[role]?.forEach((id, i) => this.part(id, ["rig", role, i]));
  }

  // Motion

  private motion(id: string, source: NonNullable<Source["motions"]>[string]): Motion {
    const path: Path = ["motions", id];
    this.fields(source, path, "motion");
    const tracks = new Map<string, Key[]>();
    const events: NonNullable<Motion["events"]> = [];
    let clock = 0;
    let end = 0;

    const legs = this.limbs.filter((l) => this.src.rig?.feet?.includes(this.parts[l.target].id));
    source.beats?.forEach((beat, i) => {
      const at: Path = [...path, "beats", i];
      this.fields(beat, at, "beat");
      const verb = beat.do === undefined ? undefined : VERBS[beat.do];
      if (beat.do !== undefined && !verb) this.stop([...at, "do"], `no verb called "${beat.do}"${suggest(beat.do, Object.keys(VERBS))} Verbs: ${Object.keys(VERBS).join(", ")}`);
      if (!verb && !beat.pose && beat.send === undefined) this.stop(at, 'needs a "do" verb, a "pose", or both');
      // A beat that only tells the app something takes no time.
      const length = beat.for ?? verb?.for ?? (beat.pose ? 0.3 : 0);
      if (!(length > 0) && (verb || beat.pose)) this.stop([...at, "for"], "must be a number of seconds above 0");
      const start = beat.at ?? clock;
      if (!(start >= 0)) this.stop([...at, "at"], "must be 0 or later");
      clock = start + length;
      if (beat.send !== undefined) events.push({ t: round(start, 5), name: String(beat.send) });
      for (const part of Object.keys(beat.lag ?? {})) this.part(part, [...at, "lag", part]);

      const to = (prop: string, from: number, until: number, value: number, ease?: SourceEase) => {
        const lag = beat.lag?.[prop.split(".")[0]] ?? 0;
        end = Math.max(end, until + lag);
        this.key(tracks, prop, from + lag, until + lag, value, ease ?? "inOut", at);
      };
      const pose = () => {
        const reach = verb?.peak?.(start, clock) ?? clock;
        for (const [prop, value] of Object.entries(beat.pose ?? {})) {
          if (isColorProp(prop)) {
            const moved = [...tracks].filter(([p, keys]) => p.startsWith(`${prop}#`) && keys.at(-1)!.v !== 0).map(([p]) => p);
            const [target] = this.tints(prop, [value], [...at, "pose", prop]);
            for (const p of moved) if (p !== target?.[0]) to(p, start, reach, 0, beat.ease);
            if (target) to(target[0], start, reach, 1, beat.ease);
            continue;
          }
          const props = this.expand(prop, [...at, "pose", prop]);
          if (!Number.isFinite(value)) this.stop([...at, "pose", prop], "must be a number");
          for (const p of props) to(p, start, reach, value as number, beat.ease);
        }
      };
      // A verb with a peak goes on after its pose is reached, so it has to know about the pose first.
      if (verb?.peak) pose();
      if (verb) {
        for (const field of ["amount", "height", "angle", "times"] as const)
          if (beat[field] !== undefined && !(field in verb.options))
            this.warn([...at, field], `"${beat.do}" ignores "${field}"${Object.keys(verb.options).length ? `. It takes ${Object.keys(verb.options).join(", ")}` : ""}`);
        const stage: Stage = {
          rig: this.src.rig ?? {},
          legs: legs.length ? legs.reduce((sum, l) => sum + l.lengths[0] + l.lengths[1], 0) / legs.length : 0,
          to,
          displaced: () => [...tracks].filter(([p, keys]) => Math.abs(keys.at(-1)!.v - this.rest(p)) > 1e-6).map(([p]) => p),
          rest: (p) => this.rest(p),
        };
        verb.run(stage, { amount: 0, height: 0, angle: 0, times: 1, ...verb.options, ...defined(beat) }, start, clock, this.targets(beat, verb.needs, at));
      }
      if (!verb?.peak) pose();
      if (beat.ease !== undefined) this.checkEase(beat.ease, [...at, "ease"]);
      end = Math.max(end, clock);
    });

    for (const [prop, keys] of Object.entries(source.tracks ?? {})) {
      const at = [...path, "tracks", prop];
      if (!Array.isArray(keys) || !keys.length) this.stop(at, "must be a list of [time, value, ease] keys");
      const moves: [string, unknown[]][] = isColorProp(prop) ? this.tints(prop, keys.map((k) => k[1]), at) : this.expand(prop, at).map((p) => [p, keys.map((k) => k[1])]);
      for (const [p, values] of moves) {
        if (tracks.has(p)) this.stop(at, `a beat in this motion already moves "${p}"`);
        tracks.set(p, keys.map(([t, , ease], k) => {
          const v = values[k] as number;
          if (!Number.isFinite(t) || !Number.isFinite(v)) this.stop([...at, k], "must be [time, value] or [time, value, ease]");
          if (k && t <= keys[k - 1][0]) this.stop([...at, k], "keys must be in time order");
          if (ease !== undefined) this.checkEase(ease, [...at, k, 2]);
          end = Math.max(end, t);
          return makeKey(t, v, ease ?? "inOut");
        }));
      }
    }

    const duration = round(source.duration ?? (tracks.size ? Math.max(end, STILL) : end), 5);
    if (!(duration > 0)) this.stop(path, "has no beats or tracks");
    if (duration < end - 1e-4) this.warn([...path, "duration"], `cuts the motion short: it runs for ${round(end)}s`);
    return {
      id, duration, loop: source.loop ?? false, ...(events.length && { events }), ...(source.essential && { essential: true }),
      tracks: [...tracks].map(([prop, keys]) => {
        const slot = this.slot(prop, path);
        const base = this.base(prop);
        return { slot, keys: keys.map((k) => ({ ...k, t: round(k.t, 5), v: round(k.v - base, 5) })) };
      }),
    };
  }

  private targets(beat: Beat, needs: (keyof NonNullable<Source["rig"]>)[], path: Path): string[] {
    if (beat.part !== undefined) {
      if (needs.length !== 1) this.stop([...path, "part"], `"${beat.do}" doesn't act on a single part`);
      this.part(beat.part, [...path, "part"]);
      return [beat.part];
    }
    return needs.flatMap((role) => {
      const value = this.src.rig?.[role];
      if (!value?.length) this.stop([...path, "do"], `"${beat.do}" needs "rig": {"${role}": ...} to say which part is the ${role}`);
      return value;
    });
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
    if (typeof ease === "string" && !(ease in EASES)) this.stop(path, `no ease called "${ease}"${suggest(ease, Object.keys(EASES))} Eases: ${Object.keys(EASES).join(", ")}`);
    if (Array.isArray(ease) && !(ease.length === 4 && ease.every(Number.isFinite) && ease[0] >= 0 && ease[0] <= 1 && ease[2] >= 0 && ease[2] <= 1))
      this.stop(path, "a curve is [x1, y1, x2, y2] with x1 and x2 between 0 and 1");
    if (isObject(ease) && !((ease as { spring: number }).spring > 0)) this.stop(path, 'a spring is {"spring": number of wobbles}, above 0');
  }

  private rest(prop: string): number {
    const [part, name] = prop.split(".");
    return name === "scaleX" || name === "scaleY" || name === "end" ? 1 : name === "opacity" ? this.parts[this.index.get(part)!].opacity : 0;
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

  private expand(prop: string, path: Path): string[] {
    const props = prop.endsWith(".scale") ? [`${prop}X`, `${prop}Y`] : [prop];
    for (const p of props) this.slot(p, path);
    return props;
  }

  private slot(name: string, path: Path): number {
    const [id, prop, extra] = String(name).split(".");
    if (!prop || extra !== undefined) this.stop(path, `"${name}" should look like "part.property", for example "head.rotate"`);
    const part = this.part(id, path);
    if (this.sources[part].limb) this.stop(path, `"${id}" is a limb and follows its ends. Move "${this.sources[part].limb!.to}" or the limb's parent instead`);
    const morph = this.morphNames[part].indexOf(prop);
    const [kind, color] = prop.split("#");
    let code = morph >= 0 ? MORPH + morph : PROPS.indexOf(prop);
    if (color !== undefined) {
      const tints = (this.parts[part].tints ??= []);
      let k = tints.findIndex((t) => t.of === kind && t.color === `#${color}`);
      if (k < 0) k = tints.push({ of: kind as "fill" | "stroke", color: `#${color}` }) - 1;
      code = MORPH + this.morphNames[part].length + k;
    } else if ((prop === "start" || prop === "end") && !this.sources[part].stroke) this.stop(path, `"${id}" has no stroke, and "${prop}" is about how much of a stroke is drawn`);
    if (code < 0) {
      const known = [...PROPS, "scale", ...this.morphNames[part]];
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
    if (!isObject(layer.states)) this.stop([...path, "states"], "must be an object of states");
    const names = Object.keys(layer.states);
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
    const motions = Object.keys(this.src.motions ?? {});
    return {
      id,
      start: state(layer.start, [...path, "start"]),
      on: on(layer.on, [...path, "on"]),
      states: names.map((name) => {
        const s = layer.states[name];
        const at = [...path, "states", name];
        this.fields(s, at, "state");
        const motion = s.motion === undefined ? -1 : motions.indexOf(s.motion);
        if (s.motion !== undefined && motion < 0) this.stop([...at, "motion"], `no motion called "${s.motion}"${suggest(s.motion, motions)}`);
        if (s.then !== undefined && this.src.motions?.[s.motion ?? ""]?.loop) this.warn([...at, "then"], `leaves after one cycle although "${s.motion}" loops`);
        return {
          id: name,
          motion,
          then: s.then === undefined ? -1 : state(s.then, [...at, "then"]),
          fade: s.fade ?? DEFAULT_FADE,
          on: on(s.on, [...at, "on"]),
          when: (s.when ?? []).map((w, i): Condition => {
            const here = [...at, "when", i];
            this.fields(w, here, "when");
            this.input(w.input, [...here, "input"]);
            const op = (["is", "above", "below"] as const).filter((k) => w[k] !== undefined);
            if (op.length !== 1) this.stop(here, 'needs exactly one of "is", "above" or "below"');
            return { input: w.input, op: op[0], value: Number(w[op[0]]), to: state(w.to, [...here, "to"]) };
          }),
        };
      }),
    };
  }

  private input(name: string, path: Path, type?: string) {
    const { inputs = {} } = this.src;
    if (!(name in inputs)) this.stop(path, `no input called "${name}"${suggest(name, Object.keys(inputs))} Declare it under "inputs"`);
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
    this.problems.push({ level: "error", path, message });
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

const defined = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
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
