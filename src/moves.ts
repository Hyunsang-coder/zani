import { GAITS, VERBS, numbered } from "./verbs.ts";
import type { Beat, Rig, Source, SourceLayer, SourceMotion, SourceState, Style, Vec } from "./source.ts";

/** Where a borrowed motion came from, and how much larger this character is than the one it was made for. */
export interface Loan {
  index: number;
  from: string;
  scale: number;
  /** The same for what is in its head, whose size has little to do with how tall it is. */
  head: { parts: Set<string>; scale: number };
  /** What to multiply the moves of its arms by, so that they end up pointing the same way and stay clear of its head. */
  arms: { rotate: number; curl: number; stretch: number };
  /** -1 if its tail is on the other side of the picture. */
  tail: number;
  style?: Style;
  /** For a head that turns: how far the face slid for a full look aside, up and down in these moves. */
  look?: { aside: number; up: number; down: number };
}

/** What slides when a head that can't turn looks round. */
const SLIDES = /^(face|fringe|front|ears|hairBack|cheeks|ear[LR*])\.[xy]$/;

/** The same motion for a head that turns, instead of sliding the parts of its face. */
function turning(motion: SourceMotion, look: NonNullable<Loan["look"]>): SourceMotion {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const swap = <T>(from: Record<string, T> | undefined, change: (v: T, by: (v: number) => number) => T) => from && Object.fromEntries(Object.entries(from).flatMap(([name, v]) =>
    name === "face.x" ? [["head.turnX", change(v, (n) => round(n / look.aside))]]
    : name === "face.y" ? [["head.turnY", change(v, (n) => round(n / (n < 0 ? look.up : look.down)))]]
    : SLIDES.test(name) ? [] : [[name, v]])) as Record<string, T>;
  return {
    ...motion,
    ...(motion.beats && { beats: motion.beats.map((b) => ({ ...b, ...(b.pose && { pose: swap(b.pose, (v, by) => by(v as number)) }) })) }),
    ...(motion.tracks && { tracks: swap(motion.tracks, (keys, by) => keys.map(([t, v, ...ease]) => [t, by(v as number), ...ease] as (typeof keys)[number])) }),
  };
}

/** The same motion with less of everything that makes a body look like rubber. */
function styled(motion: SourceMotion, { stretch, squash, sway }: Style): SourceMotion {
  // Lying down is no squash: the head keeps its size by undoing exactly what the body does.
  const lies = motion.beats?.some((b) => b.pose && "head.scaleY" in b.pose);
  const share = (name: string, v: number) => {
    const [part, prop] = name.split(".");
    if (/^arm/.test(part)) return /^(stretch|x|y)$/.test(prop) ? stretch : 1;
    if (part === "body" && /^scale/.test(prop)) return lies ? 1 : squash;
    // A head goes down into the shoulders more easily than up off the neck.
    if (part === "head" && prop === "y") return lies ? 1 : v < 0 ? squash * sway : sway;
    return /^(body|head|chest|hips|foot[LR*]|irises|face)$/.test(part) && /^(x|y|rotate)$/.test(prop) ? sway : 1;
  };
  const less = (name: string, v: number) => {
    const rest = /\.scale/.test(name) ? 1 : 0;
    return Math.round((rest + (v - rest) * share(name, v)) * 1000) / 1000;
  };
  return {
    ...motion,
    ...(motion.beats && { beats: motion.beats.map((b) => ({ ...b, ...(b.pose && { pose: Object.fromEntries(Object.entries(b.pose).map(([name, v]) => [name, typeof v === "number" ? less(name, v) : v])) }) })) }),
    ...(motion.tracks && { tracks: Object.fromEntries(Object.entries(motion.tracks).map(([name, keys]) => [name, keys.map(([t, v, ...ease]) => [t, typeof v === "number" ? less(name, v) : v, ...ease] as (typeof keys)[number])])) }),
  };
}

/** A motion of a file of moves the way a style has it. */
export const inStyle = (lib: Source, id: string, style?: Style): SourceMotion =>
  style?.motions?.[id] ?? (style ? styled(lib.motions![id], style) : lib.motions![id]);

/** What to multiply a borrowed distance by. The part can be "brow*" too. */
export const far = (loan: Loan, part: string) =>
  (part.endsWith("*") ? ["L", "R"].map((side) => part.slice(0, -1) + side) : [part]).some((id) => loan.head.parts.has(id)) ? loan.head.scale : loan.scale;

/** What to multiply a borrowed angle by. The part can be "arm*" too. */
export const turn = (loan: Loan | undefined, part: string, prop: string) =>
  !loan ? 1 : /^arm[LR*]$/.test(part) ? (loan.arms[prop as keyof Loan["arms"]] ?? 1) : part === "tail" && (prop === "rotate" || prop === "curl") ? loan.tail : 1;

/** From the root of a limb to its end. */
export type Line = [Vec, Vec];

/** How far an arm on the left stands out from the body, in degrees: 0 hangs straight down, 180 points straight up. */
export const hang = ([x, y]: Vec, [tx, ty]: Vec) => (Math.atan2(x - tx, ty - y) * 180) / Math.PI;

/** How far an arm can go up before the hand of a stretched arm is behind the head, on the same scale. */
function clear([root, end]: Line, behind: (x: number, y: number) => boolean): number {
  const long = Math.hypot(end[0] - root[0], end[1] - root[1]) * 1.3;
  for (let angle = Math.ceil(hang(root, end)); angle < 180; angle++) {
    const turn = (angle * Math.PI) / 180;
    if (behind(root[0] - Math.sin(turn) * long, root[1] + Math.cos(turn) * long)) return angle;
  }
  return 180;
}

/** Writes a borrowed motion the way this character would have it: its own sizes and angles, and only what it has parts and looks for. */
export function fit(motion: SourceMotion, loan: Loan, parts: string[], rig: Rig, looks: NonNullable<Source["looks"]> = {}): SourceMotion {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const sides = (name: string) => (name.endsWith("*") ? ["*", "L", "R"].map((side) => name.slice(0, -1) + side) : [name]);
  const has = (part: string) => (part.endsWith("#") ? numbered(part, parts).length > 0 : sides(part).some((id) => parts.includes(id) || parts.includes(`${id}:1`)));
  const group = (name: string) => looks[[...sides(name), name.replace(/[LR]$/, "*")].find((id) => looks[id])!];
  const dressed = (look?: Record<string, string>) => only(look, (name) => !!group(name), (name, id) => (group(name)[id] ? id : Object.keys(group(name))[0]));
  const by = (name: string) => {
    const [part, prop] = name.split(".");
    return prop === "x" || prop === "y" ? far(loan, part) : turn(loan, part, prop);
  };
  const only = <T>(from: Record<string, T> | undefined, keep: (name: string) => boolean, change = (_: string, v: T) => v) => {
    const kept = Object.entries(from ?? {}).filter(([name]) => keep(name)).map(([name, v]) => [name, change(name, v)]);
    return kept.length ? (Object.fromEntries(kept) as Record<string, T>) : undefined;
  };
  const moves = (name: string) => has(name.split(".")[0]);
  if (loan.look) motion = turning(motion, loan.look);
  const scaled = <T>(name: string, v: T) => (typeof v === "number" && by(name) !== 1 ? round(v * by(name)) : v) as T;
  const { needs, ...rest } = motion;
  return JSON.parse(JSON.stringify({
    ...rest, look: dressed(motion.look), lag: only(motion.lag, has),
    beats: motion.beats?.map((b): Beat => {
      const [pose, look] = [only(b.pose, moves, scaled), dressed(b.look)];
      // A beat with nothing left to do still takes its time.
      const idle = [b.part, b.foot].some((id) => id !== undefined && !has(id)) || (b.do && !b.part && VERBS[b.do].needs.some((role) => !rig[role]?.length)) || !(b.do || pose || look || b.send);
      return { ...b, ...(idle && { do: "hold", part: undefined, ease: undefined, for: b.for ?? (b.do ? VERBS[b.do].for : undefined) }), look, lag: only(b.lag, has), pose, height: b.height && round(b.height * loan.scale) };
    }),
    tracks: only(motion.tracks, moves, (name, keys) => keys.map(([t, v, ...ease]) => [t, scaled(name, v), ...ease] as (typeof keys)[number])),
  }));
}

/**
 * Lays the motions, inputs and reactions of other files under this one. What the
 * file says itself wins, and whatever this character has no parts for is left out.
 */
export function borrow(
  src: Source, libraries: Record<string, Source>, has: (part: string) => boolean, stature: number | undefined, line: (part: string) => Line | undefined,
  behind: (x: number, y: number) => boolean, fail: (index: number, message: string) => never,
): { source: Source; loans: Map<string, Loan> } {
  const loans = new Map<string, Loan>();
  const source: Source = { ...src, motions: { ...src.motions }, inputs: { ...src.inputs }, layers: { ...src.layers }, drives: [...(src.drives ?? [])], taps: { ...src.taps } };
  const { motions, inputs, layers, drives, taps } = source as Required<Source>;
  const turns = src.parts.some((p) => p.id === "head" && p.turn);

  const drawn = (name: RegExp) => src.parts.flatMap((p, i) => (p.shape !== undefined && name.test(p.id) ? [i] : []));
  const armsBehind = Math.min(...drawn(/^armL(-|$)/)) < Math.max(...drawn(/^torso(-|$)/));
  const above = new Map(src.parts.map((p) => [p.id, p.parent]));
  const within = (id: string | undefined): boolean => id !== undefined && (id === "head" || within(above.get(id)));

  (src.use ?? []).forEach((entry, index) => {
    const { from, only, scale } = typeof entry === "string" ? { from: entry, only: undefined, scale: undefined } : entry;
    const lib = libraries[from];
    if (!lib) fail(index, `can't find moves called "${from}". \`zani moves\` lists the built-in ones, and a file is written "./name.json"`);
    if (src.style !== undefined && lib.styles && !lib.styles[src.style]) fail(index, `"${from}" has no style called "${src.style}". It has ${Object.keys(lib.styles).join(", ")}`);
    const named = lib.styles?.[src.style!];
    const style = named?.behind && armsBehind ? { ...named, motions: { ...named.motions, ...named.behind } } : named;
    const [root, head] = ["root", "head"].map((id) => lib.parts?.find((p) => p.id === id)?.pivot?.[1]);
    const size = (scale ?? 1) * (stature !== undefined && root !== undefined && head !== undefined ? stature / (root - head) : src.size[1] / lib.size[1]);
    const both = (id: string): [Line, Line] | undefined => {
      const [mine, theirs] = [line(id), lib.parts?.find((p) => p.id === id)];
      return mine && theirs?.pivot && theirs.tip && [mine, [theirs.pivot, theirs.tip]];
    };
    const [arms, tails] = [both("armL"), both("tail")];
    // An arm that stands out further at rest has less of the way to go until it points straight up.
    const upTo = (mine: number, theirs: number) => (arms ? (mine - hang(...arms[0])) / (theirs - hang(...arms[1])) : 1);
    const skull = lib.parts?.find((p) => p.id === "head")?.shape as { ellipse: number[] } | undefined;
    // Beside a wider head than the one it was made for, an arm goes up less, and straighter and longer to make up for it.
    const beside = arms && skull ? upTo(clear(arms[0], behind), clear(arms[1], (x, y) => {
      const [cx, cy, rx, ry] = skull.ellipse;
      return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
    })) : Infinity;
    const ball = src.parts.find((p) => p.id === "head")?.turn?.ball;
    const inHead = new Set(src.parts.flatMap((p) => (within(p.id) ? [p.id] : [])));
    const inside = { parts: inHead, scale: ball && skull ? Math.min(size, (scale ?? 1) * ball[2] / skull.ellipse[2]) : size };
    const less = Math.min(1, beside);
    const reach = { rotate: Math.min(upTo(180, 180), beside), curl: Math.max(0, 3 * less - 2), stretch: 1 / less };
    const tail = tails && (tails[0][1][0] - tails[0][0][0]) * (tails[1][1][0] - tails[1][0][0]) < 0 ? -1 : 1;
    const slid = (move: string) => lib.drives?.find((d) => d.move === move)?.to as Vec | undefined;
    const [aside, down] = [slid("face.x"), slid("face.y")];
    const look = turns && aside && down ? { aside: aside[1], up: -down[0], down: down[1] } : undefined;
    const starts = new Set(Object.values(lib.layers ?? {}).map((l) => l.states![l.start!].motion));
    for (const name of only ?? []) if (!lib.motions?.[name]) fail(index, `"${from}" has no motion called "${name}". It has ${Object.keys(lib.motions ?? {}).join(", ")}`);
    for (const id of Object.keys(lib.motions ?? {})) {
      const motion = inStyle(lib, id, style);
      const wanted = !only || only.includes(id) || starts.has(id);
      if (!wanted || motions[id] || !(motion.needs ?? []).every(has)) continue;
      motions[id] = look ? turning(motion, look) : motion;
      loans.set(id, { index, from, scale: size, head: inside, arms: reach, tail, style, look });
    }

    for (const [id, theirs] of Object.entries(lib.layers ?? {})) {
      const mine = src.layers?.[id];
      const states: Record<string, SourceState> = {};
      for (const [name, state] of Object.entries(theirs.states!)) if (state.motion === undefined || motions[state.motion]) states[name] = state;
      if (!states[theirs.start!]) continue;
      Object.assign(states, mine?.states);
      const kept = (on: Record<string, string> = {}) => Object.fromEntries(Object.entries(on).filter(([, to]) => states[to]));
      for (const [name, state] of Object.entries(states)) {
        if (mine?.states?.[name]) continue;
        states[name] = {
          ...state, on: kept(state.on),
          // Someone without that foot, or who walks in a way of their own, needn't wait for it.
          when: (state.when ?? []).filter((w) => states[w.to]).map((w) => (typeof w.at === "string" && !(has(w.at) && motions[state.motion!].beats?.some((b) => b.do! in GAITS)) ? { ...w, at: undefined } : w)),
          then: state.then === undefined || states[state.then] ? state.then : theirs.start,
        };
      }
      const layer: SourceLayer = { start: mine?.start ?? theirs.start, on: { ...kept(theirs.on), ...mine?.on }, when: [...(mine?.when ?? []), ...(theirs.when ?? []).filter((w) => states[w.to])], states };
      layers[id] = layer;
    }

    for (const drive of lib.drives ?? []) {
      const [part, prop] = drive.move.split(".");
      if (!has(part) || (/^turn[XY]$/.test(prop) ? !turns : look && SLIDES.test(drive.move)) || src.drives?.some((d) => d.input === drive.input && d.move === drive.move)) continue;
      drives.push(prop === "x" || prop === "y" ? { ...drive, to: (drive.to as Vec).map((v) => v * (inHead.has(part) ? inside.scale : size)) as Vec } : drive);
    }

    const used = new Set(drives.map((d) => d.input));
    for (const layer of Object.values(layers))
      for (const { on, when } of [layer, ...Object.values(layer.states!)] as SourceState[]) for (const name of [...Object.keys(on ?? {}), ...(when ?? []).map((w) => w.input)]) used.add(name);
    for (const [name, value] of Object.entries(lib.inputs ?? {})) if (used.has(name)) inputs[name] ??= value;
    for (const [part, does] of Object.entries(lib.taps ?? {}))
      if (has(part) && (typeof does === "string" ? [does] : Object.keys(does!)).every((name) => name in inputs) && taps[part] === undefined) taps[part] = does;
  });
  return { source, loans };
}
