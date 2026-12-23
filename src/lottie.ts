import type { Doc, Paint } from "./doc.ts";
import { runner } from "./film.ts";
import type { FilmOptions } from "./film.ts";
import { Player } from "./player.ts";

const FPS = 60;

export interface LottieOptions extends Pick<FilmOptions, "from" | "to" | "events" | "inputs" | "reduced"> {
  /** The last frame is the first one again. */
  loop?: boolean;
}

/** A property as it was on every frame. */
type Samples = number[][];
type Matrix = [number, number, number, number, number, number];

interface Recorded {
  /** 0 as well when there is nothing of it to see for another reason. */
  alpha: number[];
  world: Matrix[];
  /** Per contour, on the canvas and as the part itself has it. */
  placed: Samples[];
  own: Samples[];
  width: number[];
  dash: Samples;
  /** Where its line starts and ends, and how much of the first piece is cut off before that. */
  span: Samples;
  fill: Samples;
  stroke: Samples;
}

interface Channel {
  /** How far the value may be off. */
  slack: number;
  /** More than this from one frame to the next is a jump, with nothing in between. */
  jump: number;
  digits: number;
}

const round = (v: number, digits: number) => Number(v.toFixed(digits)) + 0;

interface Key {
  t: number;
  /** On the way to the next key: nothing, or how the way is spread over the time, as the heights of the two handles of a curve. */
  hold: boolean;
  ease: [number, number];
}

const LINEAR: [number, number] = [0.333, 0.667];

/** The curve with handles at a third and two thirds of the time that follows the samples between two keys best. */
function eased(samples: Samples, from: number, to: number): [number, number] {
  const [a, b] = [samples[from], samples[to]];
  const way = a.map((v, k) => b[k] - v);
  const whole = way.reduce((sum, v) => sum + v * v, 0);
  if (to - from < 3 || whole < 1e-12) return LINEAR;
  let [pp, pq, qq, pr, qr] = [0, 0, 0, 0, 0];
  for (let i = from + 1; i < to; i++) {
    const u = (i - from) / (to - from);
    const [p, q] = [3 * (1 - u) ** 2 * u, 3 * (1 - u) * u * u];
    const rest = way.reduce((sum, v, k) => sum + v * (samples[i][k] - a[k]), 0) / whole - u ** 3;
    [pp, pq, qq, pr, qr] = [pp + p * p, pq + p * q, qq + q * q, pr + p * rest, qr + q * rest];
  }
  const det = pp * qq - pq * pq;
  if (Math.abs(det) < 1e-9) return LINEAR;
  // Handles far beyond the way itself would make much of the smallest mistake in it.
  const height = (v: number) => round(Math.min(2, Math.max(-1, v)), 3);
  return [height((pr * qq - qr * pq) / det), height((qr * pp - pr * pq) / det)];
}

/** The fewest keys whose curves stay close to every sample. */
function keysOf(samples: Samples, shown: boolean[], { slack, jump }: Channel): Key[] {
  const off = (a: number[], b: number[]) => a.reduce((most, v, k) => Math.max(most, Math.abs(v - b[k])), 0);
  const fits = (from: number, to: number, [y1, y2]: [number, number]) => {
    const [a, b] = [samples[from], samples[to]];
    for (let i = from + 1; i < to; i++) {
      const u = (i - from) / (to - from);
      const at = 3 * (1 - u) ** 2 * u * y1 + 3 * (1 - u) * u * u * y2 + u ** 3;
      if (samples[i].some((v, k) => Math.abs(v - a[k] - (b[k] - a[k]) * at) > slack)) return false;
    }
    return true;
  };
  const out: Key[] = [];
  let t = 0;
  while (t < samples.length - 1) {
    if ((!shown[t] && shown[t + 1]) || off(samples[t], samples[t + 1]) > jump) {
      out.push({ t: t++, hold: true, ease: LINEAR });
      continue;
    }
    let end = t + 1;
    let ease = LINEAR;
    let missed = 0;
    // A longer way can fit again where a shorter one doesn't, so look a little further.
    for (let to = t + 2; to < samples.length && missed < 6; to++) {
      if ((!shown[to - 1] && shown[to]) || off(samples[to - 1], samples[to]) > jump) break;
      const curve = eased(samples, t, to);
      if (fits(t, to, curve)) [end, ease, missed] = [to, curve, 0];
      else missed++;
    }
    out.push({ t, hold: false, ease });
    t = end;
  }
  out.push({ t, hold: false, ease: LINEAR });
  return out;
}

/** Where nobody can see a part, it may as well stay as it was. */
function settled(samples: Samples, shown: boolean[]): Samples {
  let last = samples[Math.max(0, shown.indexOf(true))];
  return samples.map((v, i) => (last = shown[i] ? v : last));
}

function property(samples: Samples, shown: boolean[], channel: Channel, times: number[], write: (v: number[]) => unknown = (v) => (v.length === 1 ? v[0] : v)) {
  const values = settled(samples, shown);
  const say = (v: number[]) => write(v.map((n) => round(n, channel.digits)));
  if (values.every((v) => v.every((n, k) => Math.abs(n - values[0][k]) <= channel.slack / 2))) return { a: 0, k: say(values[0]) };
  const keys = keysOf(values, shown, channel);
  return {
    a: 1,
    k: keys.map(({ t, hold, ease: [y1, y2] }, i) => {
      const said = say(values[t]);
      const key = { t: times[t], s: Array.isArray(said) ? said : [said] };
      if (i === keys.length - 1) return key;
      return hold ? { ...key, h: 1 } : { ...key, i: { x: 0.667, y: y2 }, o: { x: 0.333, y: y1 } };
    }),
  };
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Turn, scales and skew that make up a matrix, as close to the turn before as they can be. */
function apart([a, b, c, d]: Matrix, before: number): { turn: number; scale: [number, number]; skew: number } {
  let sx = Math.hypot(a, b);
  let turn: number, sy: number, skew = 0;
  if (sx < 1e-6) {
    [turn, sx, sy] = [Math.atan2(-c, d), 0, Math.hypot(c, d)];
  } else {
    turn = Math.atan2(b, a);
    sy = (a * d - b * c) / sx;
    if (Math.abs(sy) > 1e-4) skew = -Math.atan((a * c + b * d) / (sx * sy));
  }
  turn = (turn * 180) / Math.PI;
  const near = (v: number, round: number) => v + round * Math.round((before - v) / round);
  // Half a turn and both scales the other way round is the same thing.
  const half = near(turn, 180);
  if (Math.round((half - turn) / 180) % 2) [sx, sy] = [-sx, -sy];
  return { turn: half, scale: [sx * 100, sy * 100], skew: (skew * 180) / Math.PI };
}

/** One contour the way Lottie writes it: corners, and handles relative to them. */
function shape(pts: number[], closed: boolean, meets: boolean, digits: number) {
  const n = (pts.length - 2) / 6 + 1;
  const count = closed && meets ? n - 1 : n;
  const at = (k: number) => [pts[k * 6], pts[k * 6 + 1]];
  const less = (x: number, y: number, [vx, vy]: number[]) => [round(x - vx, digits), round(y - vy, digits)];
  const [v, i, o]: number[][][] = [[], [], []];
  for (let k = 0; k < count; k++) {
    v.push(at(k).map((n) => round(n, digits)));
    o.push(k < n - 1 ? less(pts[k * 6 + 2], pts[k * 6 + 3], at(k)) : [0, 0]);
    const into = k ? k : count < n ? n - 1 : -1;
    i.push(into < 0 ? [0, 0] : less(pts[into * 6 - 2], pts[into * 6 - 1], at(into)));
  }
  return { i, o, v, c: closed };
}

const channels = (hex: string) => [1, 3, 5, 7].map((k) => (k < hex.length ? parseInt(hex.slice(k, k + 2), 16) / 255 : 1));

function tinted(color: string, tints: { color: string; weight: number }[]): number[] {
  const base = channels(color);
  const out = base.slice();
  for (const { color, weight } of tints) channels(color).forEach((v, k) => (out[k] += (v - base[k]) * weight));
  return out.map((v) => Math.min(1, Math.max(0, v)));
}

const stopsOf = (paint: Paint) => (paint.color ? [{ at: 0, color: paint.color }] : paint.stops!);

/** Plays what a film would show into a Lottie file: every part a layer, with keys only where they are needed. Words are left out, and `left` names their parts. */
export function lottie(doc: Doc, { from, to, events, inputs, reduced, loop }: LottieOptions): { json: string; left: string[] } {
  const player = new Player(doc, inputs);
  player.reduced = reduced ?? false;
  const run = runner(player, events);
  const length = round((to - from) * FPS, 3);
  const times = Array.from({ length: Math.max(1, Math.ceil(length)) }, (_, i) => i);
  const parts: Recorded[] = doc.parts.map(({ paths = [] }) => ({ alpha: [], world: [], placed: paths.map(() => []), own: paths.map(() => []), width: [], dash: [], span: [], fill: [], stroke: [] }));
  for (const n of [...times, length]) {
    if (loop && n === length) {
      for (const { placed, own, ...rest } of parts) for (const of of [...placed, ...own, ...Object.values(rest)] as unknown[][]) if (of.length) of.push(of[0]);
    } else {
      run(from + n / FPS);
      parts.forEach((rec, i) => record(player, i, rec));
    }
  }
  times.push(length);
  return new Writer(doc, parts, times, length).write();
}

function record(player: Player, i: number, rec: Recorded) {
  const part = player.doc.parts[i];
  const world = [...player.world.subarray(i * 6, i * 6 + 6)] as Matrix;
  rec.world.push(world);
  player.outline(i).forEach((pts, c) => rec.placed[c].push(pts));
  if (!part.skin && part.limb === undefined) {
    player.world.set(IDENTITY, i * 6);
    player.outline(i).forEach((pts, c) => rec.own[c].push(pts));
    player.world.set(world, i * 6);
  }
  rec.width.push(player.strokeWidth(i));
  rec.dash.push(player.dash(i));
  const cut = player.trimmed(i);
  rec.span.push([...player.span(i).map((v) => v * 100), cut?.[0]?.before ?? 0]);
  // Some players show the round ends of a line of which nothing is drawn yet.
  rec.alpha.push(cut?.length === 0 && !part.fill ? 0 : player.alpha[i]);
  if (part.fill) rec.fill.push(stopsOf(part.fill).flatMap((s) => tinted(s.color, player.tints(i, "fill"))));
  if (part.stroke) rec.stroke.push(tinted(part.stroke.color, player.tints(i, "stroke")));
}

type Json = Record<string, unknown>;

class Writer {
  private assets: Json[] = [];
  private digits: number;
  private slack: number;
  private jump: number;
  private doc: Doc;
  private parts: Recorded[];
  private times: number[];
  private length: number;

  constructor(doc: Doc, parts: Recorded[], times: number[], length: number) {
    [this.doc, this.parts, this.times, this.length] = [doc, parts, times, length];
    const size = Math.max(...doc.size);
    this.digits = size >= 250 ? 1 : 2;
    this.slack = size / 1250;
    this.jump = size / 10;
  }

  write(): { json: string; left: string[] } {
    const { doc, parts } = this;
    const seen = (i: number) => parts[i].alpha.some((a) => a > 0);
    const left = doc.parts.flatMap((part, i) => (part.text && seen(i) ? [part.id] : []));
    // Neighbors that show inside the same shapes share the masks.
    const groups: { clip: number[]; layers: Json[] }[] = [];
    doc.parts.forEach((part, i) => {
      if (!part.paths || !(part.fill || part.stroke) || !seen(i)) return;
      const clip = part.clip ?? [];
      if (groups.at(-1)?.clip.join() !== clip.join()) groups.push({ clip, layers: [] });
      groups.at(-1)!.layers.push(...this.drawn(i));
    });
    const layers = groups.flatMap(({ clip, layers }) => clip.reduce((inside, c) => this.masked(inside, c), layers));
    const [w, h] = doc.size;
    return { json: JSON.stringify({ v: "5.7.4", nm: doc.name, fr: FPS, ip: 0, op: this.length, w, h, ddd: 0, assets: this.assets, layers: this.stacked(layers), markers: [] }), left };
  }

  /** Lottie has the topmost first. Until here it was last. */
  private stacked = (layers: Json[]) => layers.map((layer, i) => ({ ddd: 0, ind: i + 1, sr: 1, ao: 0, ip: 0, op: this.length, st: 0, bm: 0, ...layer })).reverse();

  /** Shows layers only inside of a part. */
  private masked(layers: Json[], clip: number): Json[] {
    const id = `group${this.assets.length + 1}`;
    this.assets.push({ id, layers: this.stacked(layers) });
    const [w, h] = this.doc.size;
    const group = { ty: 0, nm: id, refId: id, w, h, ks: this.still() };
    const part = this.doc.parts[clip];
    const contours = this.contours(clip, this.parts[clip].placed, this.times.map(() => true));
    // One outline can be a mask, which more players get right inside of another. Several have holes that only a layer can show.
    if (contours.length === 1 && part.paths![0].closed) {
      return [{ ...group, hasMask: true, masksProperties: [{ inv: false, mode: "a", pt: contours[0].ks, o: { a: 0, k: 100 }, x: { a: 0, k: 0 } }] }];
    }
    const mask = { ty: 4, nm: `${part.id} mask`, td: 1, ks: this.still(), shapes: [this.group([...contours, { ty: "fl", c: { a: 0, k: [1, 1, 1, 1] }, o: { a: 0, k: 100 }, r: part.evenOdd ? 2 : 1 }])] };
    return [{ ...group, tt: 1 }, mask];
  }

  private drawn(i: number): Json[] {
    const { fill, stroke, evenOdd, limb, skin, id } = this.doc.parts[i];
    const rec = this.parts[i];
    const shown = rec.alpha.map((a) => a > 0);
    const bends = Boolean(skin) || limb !== undefined;
    const layer = (own: boolean, contours: Json[], paint: Json[]) => ({ ty: 4, nm: id, ks: this.placed(rec, shown, own), shapes: [this.group([...contours, ...paint])] });

    let gradient: Json | null = null;
    if (fill && !fill.color) {
      const { linear, radial } = fill;
      const [s, e] = linear ? [linear.from, linear.to] : [radial!.center, [radial!.center[0] + radial!.radius, radial!.center[1]]];
      const stops = fill.stops!;
      const clear = rec.fill.some((c) => c.some((v, k) => k % 4 === 3 && v < 1));
      const write = (c: number[]) => [...stops.flatMap(({ at }, k) => [at, ...c.slice(k * 4, k * 4 + 3)]), ...(clear ? stops.flatMap(({ at }, k) => [at, c[k * 4 + 3]]) : [])];
      gradient = { ty: "gf", o: { a: 0, k: 100 }, r: evenOdd ? 2 : 1, t: linear ? 1 : 2, s: { a: 0, k: s }, e: { a: 0, k: e }, g: { p: stops.length, k: property(rec.fill, shown, COLOR, this.times, write) } };
    }
    const flat = (of: Samples) => ({ c: property(of, shown, COLOR, this.times, (c) => [...c.slice(0, 3), 1]), o: property(of.map((c) => [c[3] * 100]), shown, PERCENT, this.times) });
    const fillPaint = fill && (gradient ?? { ty: "fl", ...flat(rec.fill), r: evenOdd ? 2 : 1 });
    // A gradient goes with the part, and so does its layer. The outline of what bends has to be brought back from the canvas for that.
    const fillOwn = !bends || Boolean(gradient);
    const fillPaths = !bends ? rec.own : gradient ? rec.placed.map((samples) => samples.map((pts, n) => back(pts, rec.world[n]))) : rec.placed;

    if (!stroke) return [layer(fillOwn, this.contours(i, fillPaths, shown), [fillPaint!])];

    // A line keeps the same width all round, which a layer that is squashed would not give it.
    const even = !bends && rec.world.every((m, n) => !shown[n] || uneven(m) * stroke.width < this.slack * 4);
    const cut = rec.span.some(([start, end], n) => shown[n] && (start > 0 || end < 100));
    const width = even ? rec.width.map(() => [stroke.width]) : rec.width.map((w) => [w]);
    const line: Channel = { slack: this.slack, jump: Infinity, digits: 3 };
    const dash = (stroke.dash ?? []).length % 2 ? [...stroke.dash!, ...stroke.dash!] : stroke.dash ?? [];
    const strokePaint: Json = {
      ty: "st", ...flat(rec.stroke), w: property(width, shown, line, this.times), lc: stroke.cap === "round" ? 2 : 1, lj: stroke.join === "round" ? 2 : 1, ml: 10,
      ...(dash.length && {
        d: [
          ...dash.map((v, k) => ({ n: k % 2 ? "g" : "d", nm: k % 2 ? "gap" : "dash", v: property(width.map(([w]) => [(v * w) / stroke.width]), shown, line, this.times) })),
          { n: "o", nm: "offset", v: property(rec.span.map(([, , before], n) => [even ? (before * stroke.width) / (rec.width[n] || 1) : before]), shown, line, this.times) },
        ],
      }),
    };
    const trim = cut ? [{
      ty: "tm", s: property(rec.span.map(([start]) => [start]), shown, PERCENT, this.times), e: property(rec.span.map(([, end]) => [end]), shown, PERCENT, this.times), o: { a: 0, k: 0 }, m: rec.placed.length > 1 ? 2 : 1,
    }] : [];
    const strokePaths = even ? rec.own : rec.placed;
    if (fillPaint && !cut && even === fillOwn && strokePaths === fillPaths) return [layer(even, this.contours(i, strokePaths, shown), [strokePaint, fillPaint])];
    const strokeLayer = layer(even, this.contours(i, strokePaths, shown), [...trim, strokePaint]);
    return fillPaint ? [layer(fillOwn, this.contours(i, fillPaths, shown), [fillPaint]), strokeLayer] : [strokeLayer];
  }

  private group = (items: Json[]) => ({ ty: "gr", it: [...items, { ty: "tr", p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 }, sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 } }] });

  private still = (): Json => ({ o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] } });

  private contours(i: number, paths: Samples[], shown: boolean[]): Json[] {
    return this.doc.parts[i].paths!.map(({ closed }, c) => {
      const meets = paths[c].every((p) => Math.hypot(p[p.length - 2] - p[0], p[p.length - 1] - p[1]) < this.slack);
      const channel = { slack: this.slack, jump: this.jump, digits: this.digits };
      return { ty: "sh", ks: property(paths[c], shown, channel, this.times, (pts) => shape(pts, closed, meets, this.digits)) };
    });
  }

  private placed(rec: Recorded, shown: boolean[], own: boolean): Json {
    const o = property(rec.alpha.map((a) => [a * 100]), rec.alpha.map(() => true), { ...PERCENT, jump: 40 }, this.times);
    if (!own) return { ...this.still(), o };
    // What a turn or a scale moves the farthest point by.
    const reach = rec.own.flat(2).reduce((most, v) => Math.max(most, Math.abs(v)), 1e-6);
    const share = this.slack / reach;
    let before = 0;
    const taken = settled(rec.world as Samples, shown).map((m) => {
      const parts = apart(m as Matrix, before);
      before = parts.turn;
      return parts;
    });
    const degrees: Channel = { slack: (share * 180) / Math.PI, jump: 60, digits: 2 };
    const skew = taken.map(({ skew }) => [skew]);
    return {
      o,
      r: property(taken.map(({ turn }) => [turn]), shown, degrees, this.times),
      p: property(rec.world.map((m) => [m[4], m[5]]), shown, { slack: this.slack, jump: this.jump, digits: this.digits + 1 }, this.times),
      a: { a: 0, k: [0, 0] },
      s: property(taken.map(({ scale }) => scale), shown, { slack: share * 100, jump: 60, digits: 2 }, this.times),
      ...(skew.some(([v]) => Math.abs(v) > degrees.slack) && { sk: property(skew, shown, degrees, this.times), sa: { a: 0, k: 0 } }),
    };
  }
}

const COLOR: Channel = { slack: 0.004, jump: 0.5, digits: 4 };
const PERCENT: Channel = { slack: 0.4, jump: Infinity, digits: 2 };

/** How much wider a line of width 1 gets one way than the other. */
function uneven([a, b, c, d]: Matrix): number {
  const [across, down] = [Math.hypot(a, b), Math.hypot(c, d)];
  return Math.abs(across - down) + Math.abs(a * c + b * d) / (Math.max(across, down) || 1);
}

function back(pts: number[], [a, b, c, d, tx, ty]: Matrix): number[] {
  const det = a * d - b * c || 1e-9;
  return pts.map((v, k) => (k % 2 ? (a * (v - ty) - b * (pts[k - 1] - tx)) / det : (d * (v - tx) - c * (pts[k + 1] - ty)) / det));
}
