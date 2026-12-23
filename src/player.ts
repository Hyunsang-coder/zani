import { DRIVEN, END, isFactor, MORPH, NUMBER, OPACITY, ROTATE, SCALE_X, SCALE_Y, START, TRAVEL, X, Y } from "./doc.ts";
import type { Doc, Key, Motion, Part, State } from "./doc.ts";
import { contains, follow, limbCurve, near, shut, trim } from "./path.ts";
import type { Cut } from "./path.ts";

/**
 * Everything advances in fixed steps, so the same inputs at the same ticks give
 * the same picture at any frame rate and on both players.
 */
export const TICK = 1 / 120;

/** (1 + wt)e^(-wt) falls to 1% at wt = 6.64, which is when a fade counts as over. */
const FADE_RATE = 6.64;

/** A shorter piece of a line would show as nothing but the dots of its round ends. */
const STUB = 0.005;
/** Farther than this in one tick, as a share of the canvas, is not a movement any more. */
const LEAP = 0.1;

export function ease(e: number[] | undefined, u: number): number {
  if (!e) return u;
  if (e.length === 0) return u < 1 ? 0 : 1;
  if (e.length === 2) {
    const response = (t: number) =>
      1 - Math.exp(-e[1] * t) * (Math.cos(e[0] * t) + (e[1] / e[0]) * Math.sin(e[0] * t));
    return response(u) / response(1);
  }
  const bezier = (a: number, b: number, s: number) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (bezier(e[0], e[2], mid) < u) lo = mid;
    else hi = mid;
  }
  return bezier(e[1], e[3], (lo + hi) / 2);
}

export function sample(keys: Key[], t: number): number {
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    if (t < keys[i].t) {
      const [a, b] = [keys[i - 1], keys[i]];
      return a.v + (b.v - a.v) * ease(b.e, (t - a.t) / (b.t - a.t));
    }
  }
  return keys[keys.length - 1].v;
}

/** One tick on the way to a value, which takes roughly `smooth` seconds. */
function approach(run: { value: number; speed: number }, target: number, smooth: number) {
  if (smooth <= 0) {
    [run.value, run.speed] = [target, 0];
    return;
  }
  const w = 4 / smooth;
  run.speed += (w * w * (target - run.value) - 2 * w * run.speed) * TICK;
  run.value += run.speed * TICK;
}

interface LayerRun {
  state: number;
  time: number;
  /** How fast it plays by now, on the way to the state's speed by `turn` a second. */
  pace: number;
  turn: number;
  /** Slots any motion in this layer touches, with matching arrays below. */
  slots: number[];
  out: number[];
  before: number[];
  /** What is left over from the state we came from, decaying to zero. */
  gap: number[];
  gapSpeed: number[];
  fadeTime: number;
  fadeRate: number;
  /** Just entered, so events at time 0 are still to come. */
  fresh: boolean;
}

interface JiggleRun {
  part: number;
  angle: number;
  speed: number;
  x: number[];
  y: number[];
  turn: number;
  turnStep: number;
}

const formats = new Map<number, Intl.NumberFormat>();

/** Writes a number the way the device's language does. */
function digits(value: number, decimals: number): string {
  if (!formats.has(decimals)) formats.set(decimals, new Intl.NumberFormat(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  // Adding 0 turns -0 into 0.
  return formats.get(decimals)!.format(Math.floor(value * 10 ** decimals + 0.5) / 10 ** decimals + 0);
}

/** After a full turn a part looks the way it did before, so there is nothing to turn back. */
const unwound = (gap: number, prop: number) => (prop === 2 && Math.abs(gap) > 270 ? gap - 360 * Math.round(gap / 360) : gap);

/** How often a motion has passed a moment of its own, less one. */
const rounds = (m: Motion, time: number, t: number) => (m.loop ? Math.floor((time - t + 1e-6) / m.duration) : time >= t - 1e-6 ? 0 : -1);

export class Player {
  readonly doc: Doc;
  /** Six numbers per part (a b c d tx ty): x' = ax + cy + tx, y' = bx + dy + ty. */
  readonly world: Float64Array;
  readonly alpha: Float64Array;
  /** How far each limb is pulled past its natural length. 1 = not stretched. */
  readonly stretch: number[];
  ticks = 0;
  /** Hears the names that motions send as they play. */
  onEvent?: (name: string) => void;
  /** Hears what every tap sets an input to, even if it was that already. A switch is 1 or 0. */
  onChange?: (input: string, value: number) => void;
  /** Holds still what would move, for people who ask for less motion. Loops stop, the rest skips to its end. Fades, colors and faces still change. */
  reduced = false;

  private inputs = new Map<string, number>();
  /** The inputs as they were at the last step, to tell which way they went. */
  private last: Map<string, number>;
  /** Where the numbers that take their time are by now. */
  private eased = new Map<string, { value: number; speed: number }>();
  /** What each input was when it was last not 0. */
  private kept = new Map<string, number>();
  private texts = new Map<string, string>();
  private fired = new Set<string>();
  private layers: LayerRun[];
  private jiggles: JiggleRun[] = [];
  private drives: { value: number; speed: number }[];
  private values: number[];
  /** Per part: x, y, rotate, scaleX, scaleY, opacity, then morph weights. */
  private props: number[][];
  private restX: number[] = [];
  private restY: number[] = [];
  /** Per part: how much of what drives set gets through. */
  private share: number[];
  private debt = 0;

  /** `inputs` are values that hold from the start: everything is where they lead to, with nothing left to play. */
  constructor(doc: Doc, inputs: Record<string, number | boolean | string> = {}) {
    this.doc = doc;
    this.world = new Float64Array(doc.parts.length * 6);
    this.alpha = new Float64Array(doc.parts.length);
    this.stretch = doc.limbs.map(() => 1);
    this.values = doc.slots.map(() => 0);
    this.share = doc.parts.map(() => 1);
    this.props = doc.parts.map((p) => [0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1, ...(p.morphs ?? []).map(() => 0), ...(p.tints ?? []).map(() => 0)]);
    for (const { id, value, text } of doc.inputs) this.set(id, text ?? value);
    for (const [input, value] of Object.entries(inputs)) this.set(input, value);
    this.last = new Map(this.inputs);
    for (const { id, smooth } of doc.inputs) if (smooth) this.eased.set(id, { value: this.get(id), speed: 0 });
    for (const i of doc.order) {
      const part = doc.parts[i];
      this.restX[i] = part.x + (part.parent < 0 ? 0 : this.restX[part.parent]);
      this.restY[i] = part.y + (part.parent < 0 ? 0 : this.restY[part.parent]);
      if (part.jiggle) this.jiggles.push({ part: i, angle: 0, speed: 0, x: [], y: [], turn: 0, turnStep: 0 });
    }
    this.layers = doc.layers.map((layer) => {
      const slots = new Set<number>();
      for (const s of layer.states) if (s.motion >= 0) for (const t of doc.motions[s.motion].tracks) slots.add(t.slot);
      const list = [...slots].sort((a, b) => a - b);
      const run: LayerRun = {
        state: layer.start, time: 0, pace: layer.states[layer.start].speed ?? 1, turn: 0, slots: list, out: [], before: [],
        gap: list.map(() => 0), gapSpeed: list.map(() => 0), fadeTime: 0, fadeRate: 0,
        // Whoever opened this knows the state it starts in, so what it sends at time 0 is no news.
        fresh: false,
      };
      run.out = this.pose(run, layer.states[layer.start].motion, 0);
      run.before = run.out;
      return run;
    });
    if (Object.keys(inputs).length) doc.layers.forEach((_, i) => this.arrive(i));
    this.drives = doc.drives.map((d) => ({ value: this.driveTarget(d), speed: 0 }));
    this.combine();
    this.solve();
  }

  fire(trigger: string) {
    this.fired.add(trigger);
  }

  set(input: string, value: number | boolean | string) {
    if (typeof value === "string") this.texts.set(input, value);
    else this.inputs.set(input, Number(value));
    if (Number(value)) this.kept.set(input, Number(value));
  }

  get(input: string): number {
    return this.inputs.get(input) ?? 0;
  }

  /** What there is to see of an input: a number that takes its time may not have reached what the app set. */
  private now(input: string): number {
    return this.eased.get(input)?.value ?? this.get(input);
  }

  /** The current state's id in each layer. */
  get states(): string[] {
    return this.layers.map((run, i) => this.doc.layers[i].states[run.state].id);
  }

  advance(seconds: number) {
    this.debt = Math.min(this.debt + seconds, 0.25);
    while (this.debt >= TICK - 1e-9) {
      this.step();
      this.debt -= TICK;
    }
  }

  step() {
    this.ticks++;
    const sent: string[] = [];
    this.doc.layers.forEach((layer, i) => {
      const run = this.layers[i];
      const next = this.nextState(i);
      if (next >= 0) this.enter(run, layer.states, next);
      const { motion, speed = 1 } = layer.states[run.state];
      const before = run.fresh ? -2e-6 : run.time;
      run.fresh = false;
      const more = speed - run.pace;
      run.pace = Math.abs(more) <= run.turn * TICK ? speed : run.pace + Math.sign(more) * run.turn * TICK;
      run.time += TICK * run.pace;
      sent.push(...this.passed(motion, before, run.time));
      run.fadeTime += TICK;
      const target = this.pose(run, motion, run.time, speed);
      const decay = run.fadeRate ? Math.exp(-run.fadeRate * run.fadeTime) : 0;
      run.before = run.out;
      run.out = target.map(
        (v, k) => v + (run.gap[k] + (run.gapSpeed[k] + run.fadeRate * run.gap[k]) * run.fadeTime) * decay,
      );
    });
    this.fired.clear();
    this.last = new Map(this.inputs);
    for (const { id, smooth } of this.doc.inputs) {
      const run = this.eased.get(id);
      if (!run) continue;
      approach(run, this.get(id), this.reduced ? 0 : smooth!);
      // Arrives in the end, so that a condition on the very number it goes to can hold.
      if (Math.abs(this.get(id) - run.value) < 1e-4 && Math.abs(run.speed) < 1e-3) [run.value, run.speed] = [this.get(id), 0];
    }
    this.doc.drives.forEach((drive, i) => {
      approach(this.drives[i], this.driveTarget(drive), this.reduced && this.travels(drive.slot) ? 0 : drive.smooth);
    });
    this.combine();
    this.solve();
    // Told last, so that a listener can fire a trigger for the next step.
    for (const name of sent) this.onEvent?.(name);
  }

  /** World-space contours of a part after morphing and skinning. */
  outline(i: number): number[][] {
    const part = this.doc.parts[i];
    if (!part.paths) return [];
    if (part.limb !== undefined) {
      const { upper, lower, target } = this.doc.limbs[part.limb];
      const joint = (p: number): [number, number] => [this.world[p * 6 + 4], this.world[p * 6 + 5]];
      return [limbCurve(joint(upper), joint(lower), joint(target))];
    }
    const weights = this.props[i];
    return part.paths.map((contour, c) => {
      const pts = contour.pts.slice();
      part.morphs?.forEach((morph, m) => {
        const w = weights[MORPH + m];
        if (w) for (let k = 0; k < pts.length; k++) pts[k] += morph[c][k] * w;
      });
      if (part.turn?.points) {
        const by = this.turned(part.turn);
        for (let k = 0; k < pts.length; k++) pts[k] += part.turn.points[c][k >> 1] * by[k % 2];
      }
      for (let k = 0; k < pts.length; k += 2) {
        const [px, py] = [pts[k], pts[k + 1]];
        if (part.skin) {
          let [sx, sy] = [0, 0];
          const { bones } = part.skin;
          for (let b = 0; b < bones.length; b++) {
            const w = part.skin.weights[c][(k / 2) * bones.length + b];
            const [lx, ly, o] = [px - this.restX[bones[b]], py - this.restY[bones[b]], bones[b] * 6];
            sx += w * (this.world[o] * lx + this.world[o + 2] * ly + this.world[o + 4]);
            sy += w * (this.world[o + 1] * lx + this.world[o + 3] * ly + this.world[o + 5]);
          }
          [pts[k], pts[k + 1]] = [sx, sy];
        } else {
          const o = i * 6;
          pts[k] = this.world[o] * px + this.world[o + 2] * py + this.world[o + 4];
          pts[k + 1] = this.world[o + 1] * px + this.world[o + 3] * py + this.world[o + 5];
        }
      }
      return pts;
    });
  }

  /** How far the middle of a face has gone with its head. */
  private turned({ of, by }: NonNullable<Part["turn"]>): [number, number] {
    return [this.props[of][MORPH] * by[0], this.props[of][MORPH + 1] * by[1]];
  }

  /** What a text part says now. */
  words(i: number): string {
    const { words, decimals, max, zero } = this.doc.parts[i].text!;
    const count = (value: number) => (max !== undefined && value > max ? `${digits(max, decimals)}+` : digits(value, decimals));
    const input = (name: string) => (zero === false ? this.now(name) || (this.kept.get(name) ?? 0) : this.now(name));
    const said = (name: string) => (name === "number" ? count(this.props[i][NUMBER]) : this.texts.get(name) ?? count(input(name)));
    return words.map((word, k) => (k % 2 ? said(word) : word)).join("");
  }

  /** How wide a part's stroke is now, with the scale of the part and its parents. */
  strokeWidth(i: number): number {
    const [a, b, c, d] = this.world.subarray(i * 6, i * 6 + 4);
    return (this.doc.parts[i].stroke?.width ?? 0) * Math.sqrt(Math.abs(a * d - b * c));
  }

  /** The lengths of a part's dashes and gaps now. Empty for a solid line. */
  dash(i: number): number[] {
    const { stroke } = this.doc.parts[i];
    return stroke?.dash?.map((v) => (v * this.strokeWidth(i)) / stroke.width) ?? [];
  }

  /** Where along its length a part's line starts and ends being drawn, from 0 to 1. */
  span(i: number): [number, number] {
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return [clamp(this.props[i][START]), clamp(1 + this.props[i][END])];
  }

  /** What to stroke when only some of the line is drawn, or null for all of it. */
  trimmed(i: number): Cut[] | null {
    const [start, end] = this.span(i);
    if (start <= 0 && end >= 1) return null;
    if (end - start < STUB) return [];
    return trim(this.outline(i).map((pts, c) => shut({ closed: this.doc.parts[i].paths![c].closed, pts })), start, end);
  }

  /** How far a fill or stroke has moved towards each of its tints. */
  tints(i: number, of: "fill" | "stroke"): { color: string; weight: number }[] {
    const { tints, morphs } = this.doc.parts[i];
    return (tints ?? []).map((t, k) => ({ ...t, weight: this.props[i][MORPH + (morphs?.length ?? 0) + k] })).filter((t) => t.of === of && t.weight !== 0);
  }

  /** The topmost part that is drawn under a point, or -1. */
  partAt(x: number, y: number): number {
    return this.doc.parts.findLastIndex(({ fill, stroke, clip }, i) => {
      if (!(fill || stroke) || this.alpha[i] <= 0.01) return false;
      if (clip?.some((c) => !contains(this.outline(c), x, y))) return false;
      const outline = this.outline(i);
      return (fill && contains(outline, x, y)) || (stroke && near(outline, x, y, this.strokeWidth(i) / 2));
    });
  }

  /** Does what a tap on the part under a point is for, or on its nearest ancestor that is for something. */
  tap(x: number, y: number): boolean {
    for (let i = this.partAt(x, y); i >= 0; i = this.doc.parts[i].parent) {
      const hits = this.doc.taps.filter(([part]) => part === i);
      for (const [, input, value] of hits) this.touch(input, value);
      if (hits.length) return true;
    }
    return false;
  }

  private touch(input: string, value?: number) {
    if (value === undefined && this.doc.inputs.find((i) => i.id === input)?.type === "trigger") return this.fire(input);
    const now = value ?? (this.get(input) ? 0 : 1);
    this.set(input, now);
    this.onChange?.(input, now);
  }

  private driveTarget({ input, from, is, to }: Doc["drives"][number]): number {
    const u = from ? (this.now(input) - from[0]) / (from[1] - from[0]) : Number(this.get(input) === is);
    return to[0] + (to[1] - to[0]) * Math.min(1, Math.max(0, u));
  }

  private nextState(i: number, settled = false): number {
    const layer = this.doc.layers[i];
    const run = this.layers[i];
    const state = layer.states[run.state];
    for (const { input, to } of state.on) if (this.fired.has(input)) return to;
    for (const { input, to } of layer.on) if (this.fired.has(input)) return to;
    const to = this.wanted(run, state, settled);
    if (to >= 0) return to;
    const duration = state.motion < 0 ? 0 : this.doc.motions[state.motion].duration;
    const { speed = 1 } = state;
    return state.then >= 0 && (speed < 0 ? run.time <= 1e-9 : speed > 0 && run.time >= duration - 1e-9) ? state.then : -1;
  }

  /** Where the values of the inputs lead from a state, or -1 if they leave it as it is. Once all has `settled`, every moment has come. */
  private wanted(run: LayerRun, state: State, settled = false): number {
    const { state: current, time, pace } = run;
    const motion: Motion | undefined = this.doc.motions[state.motion];
    const found = state.when.find(({ input, is, above, below, rises, falls, at, state: other }) => {
      const [now, last] = [other ? Number(this.layers[other[0]].state === other[1]) : this.get(input), this.last.get(input) ?? 0];
      if (at && !settled && !at.some((t) => rounds(motion!, time, t) !== rounds(motion!, time - TICK * pace, t))) return false;
      return (is === undefined || now === is) && (above === undefined || this.now(input) > above) && (below === undefined || this.now(input) < below) && (!rises || now > last) && (!falls || now < last);
    });
    // Something that happens can start a state over. Something that is merely so can't.
    return !found || (found.to === current && !found.rises && !found.falls) ? -1 : found.to;
  }

  /** Goes to the end of wherever the inputs lead, unless they leave the first state as it is: then that still has to play. */
  private arrive(i: number) {
    const run = this.layers[i];
    const { states } = this.doc.layers[i];
    for (let hops = 0; hops < states.length; hops++) {
      const next = hops ? this.nextState(i, true) : this.wanted(run, states[run.state], true);
      if (next < 0) break;
      const motion: Motion | undefined = this.doc.motions[states[next].motion];
      run.state = next;
      run.time = !motion || motion.loop || states[next].speed! < 0 ? 0 : motion.duration;
    }
    run.pace = states[run.state].speed ?? 1;
    run.out = this.pose(run, states[run.state].motion, run.time, run.pace);
    run.before = run.out;
  }

  /**
   * Switches state at once and keeps the difference in position and speed as a
   * gap that decays, so an interruption at any moment stays smooth. The same
   * motion at another speed has no gap: it gets there by changing its pace. Nor
   * has one that stands still in both.
   */
  private enter(run: LayerRun, states: State[], state: number) {
    const { motion, fade, speed = 1 } = states[state];
    const m: Motion | undefined = this.doc.motions[motion];
    const [left, end] = [states[run.state], m?.duration ?? 0];
    const goesOn = left.motion === motion && (speed === 0 || (left.speed ?? 1) !== speed);
    run.state = state;
    if (goesOn && (m?.loop || (run.time > 0 && run.time < end))) {
      run.turn = fade > 0 ? Math.abs(speed - run.pace) / fade : Infinity;
      return;
    }
    const time = goesOn ? (run.time > 0 ? end : 0) : speed < 0 ? end : 0;
    const first = this.pose(run, motion, time, speed);
    const second = this.pose(run, motion, time + TICK * speed, speed);
    // What nobody could see has nothing to carry over: a line would leave a dot where it is about to be drawn, and a count would start from the last one.
    const unseen = (slot: number) => { const { part, prop } = this.doc.slots[slot]; return (prop === START || prop === END || prop === NUMBER || prop === DRIVEN) && this.alpha[part] <= 0; };
    const blends = run.slots.map((slot) => fade > 0 && !this.doc.slots[slot].snap && !unseen(slot) && !this.stills(motion, slot));
    run.gap = run.out.map((v, k) => (blends[k] ? unwound(v - first[k], this.doc.slots[run.slots[k]].prop) : 0));
    const was = run.slots.map((slot, k) => run.out[k] - run.before[k] - this.leap(left.motion, slot, run.time - TICK * run.pace, run.time));
    const is = run.slots.map((slot, k) => second[k] - first[k] - this.leap(motion, slot, time, time + TICK * speed));
    run.gapSpeed = was.map((v, k) => (blends[k] ? (v - is[k]) / TICK : 0));
    run.fadeRate = fade > 0 ? FADE_RATE / fade : 0;
    run.fadeTime = 0;
    run.time = time;
    run.pace = speed;
    run.fresh = time === 0;
  }

  /** How far a property was put somewhere else at once between two moments, by a key that holds or a loop that starts over. That isn't speed to carry on with. */
  private leap(motion: number, slot: number, before: number, now: number): number {
    const m: Motion | undefined = this.doc.motions[motion];
    const keys = m?.tracks.find((k) => k.slot === slot)?.keys;
    if (!keys) return 0;
    const passed = (t: number) => (m.loop ? Math.floor((now - t) / m.duration) - Math.floor((before - t) / m.duration) : Number(now >= t) - Number(before >= t));
    const over = m.loop ? passed(0) * (keys[0].v - keys[keys.length - 1].v) : 0;
    return keys.reduce((sum, { t, v, e }, i) => (i && e?.length === 0 ? sum + passed(t) * (v - keys[i - 1].v) : sum), over);
  }

  /** The events between two moments of a motion, counting each round of a loop. */
  private passed(motion: number, before: number, now: number): string[] {
    const m: Motion | undefined = this.doc.motions[motion];
    if (!m?.events || now <= before) return [];
    return m.events.filter(({ t }) => rounds(m, now, t) > rounds(m, before, t)).map((e) => e.name);
  }

  private pose(run: LayerRun, motion: number, time: number, speed = 1): number[] {
    const m: Motion | undefined = this.doc.motions[motion];
    const t = m?.loop ? time - m.duration * Math.floor(time / m.duration) : time;
    return run.slots.map((slot) => {
      const { prop } = this.doc.slots[slot];
      const track = m?.tracks.find((k) => k.slot === slot);
      if (!track) return isFactor(prop) ? 1 : 0;
      return sample(track.keys, this.stills(motion, slot) ? (m.loop || speed < 0 ? 0 : m.duration) : t);
    });
  }

  /** Whether someone who asked for less motion should not see this property travel. */
  private stills(motion: number, slot: number): boolean {
    const m: Motion | undefined = this.doc.motions[motion];
    if (!this.reduced || m?.essential) return false;
    // One part of a loop can't stop while another goes on: a trail would run ahead without its plane.
    return m?.loop || this.travels(slot);
  }

  /** Whether a property is about where something is or what shape it has, rather than how it looks. */
  private travels(slot: number): boolean {
    return this.doc.slots[slot].prop <= SCALE_Y || (this.doc.slots[slot].prop >= TRAVEL && !this.isTint(slot));
  }

  private isTint(slot: number): boolean {
    const { part, prop } = this.doc.slots[slot];
    return prop >= MORPH + (this.doc.parts[part].morphs?.length ?? 0);
  }

  private combine() {
    const { slots } = this.doc;
    slots.forEach((s, i) => (this.values[i] = isFactor(s.prop) ? 1 : 0));
    for (const run of this.layers) {
      run.slots.forEach((slot, k) => {
        if (isFactor(slots[slot].prop)) this.values[slot] *= run.out[k];
        else this.values[slot] += run.out[k];
      });
    }
    this.share.fill(1);
    slots.forEach((s, i) => { if (s.prop === DRIVEN) this.share[s.part] = this.values[i]; });
    for (const i of this.doc.order) if (this.doc.parts[i].parent >= 0) this.share[i] *= this.share[this.doc.parts[i].parent];
    this.doc.drives.forEach((drive, i) => {
      // An amount is held back towards the low end of its range. A choice or a color isn't an amount.
      const share = drive.from && !this.isTint(drive.slot) ? this.share[slots[drive.slot].part] : 1;
      const value = drive.to[0] + (this.drives[i].value - drive.to[0]) * share;
      if (isFactor(slots[drive.slot].prop)) this.values[drive.slot] *= value;
      else this.values[drive.slot] += value;
    });
    slots.forEach((s, i) => (this.props[s.part][s.prop] = this.values[i]));
  }

  private solve() {
    const { world, alpha, doc } = this;
    let jiggle = 0;
    for (const i of doc.order) {
      const part = doc.parts[i];
      const p = this.props[i];
      const o = i * 6;
      let [a, b, c, d, tx, ty, fade] = [1, 0, 0, 1, 0, 0, 1];
      if (part.parent >= 0) {
        const q = part.parent * 6;
        [a, b, c, d, tx, ty] = [world[q], world[q + 1], world[q + 2], world[q + 3], world[q + 4], world[q + 5]];
        fade = alpha[part.parent];
      }
      const [along, down, round] = part.route ? follow(part.route, p[TRAVEL]) : [0, 0, 0];
      const [aside, below] = part.turn ? this.turned(part.turn).map((v) => v * part.turn!.pivot) : [0, 0];
      const [lx, ly] = [part.x + p[X] + along + aside, part.y + p[Y] + down + below];
      const [px, py] = [a * lx + c * ly + tx, b * lx + d * ly + ty];
      let turn = (((part.rotate ?? 0) + p[ROTATE] + round) * Math.PI) / 180;
      if (part.jiggle) turn += this.swing(this.jiggles[jiggle++], px, py, Math.atan2(b, a), turn);
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      world[o] = (a * cos + c * sin) * p[SCALE_X];
      world[o + 1] = (b * cos + d * sin) * p[SCALE_X];
      world[o + 2] = (c * cos - a * sin) * p[SCALE_Y];
      world[o + 3] = (d * cos - b * sin) * p[SCALE_Y];
      world[o + 4] = px;
      world[o + 5] = py;
      alpha[i] = fade * Math.min(1, Math.max(0, part.opacity + p[OPACITY]));
    }
    doc.limbs.forEach((limb, i) => {
      const [u, t] = [limb.upper * 6, limb.target * 6];
      const [sx, sy, ex, ey] = [world[u + 4], world[u + 5], world[t + 4], world[t + 5]];
      const distance = Math.hypot(ex - sx, ey - sy);
      const k = Math.max(limb.bend ? 1 : 0, distance / (limb.lengths[0] + limb.lengths[1]));
      this.stretch[i] = k;
      const [l1, l2] = [limb.lengths[0] * k, limb.lengths[1] * k];
      const reach = Math.max(distance, Math.abs(l1 - l2) + 1e-6);
      const cosine = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach);
      const first = Math.atan2(ey - sy, ex - sx) - limb.bend * Math.acos(Math.min(1, Math.max(-1, cosine)));
      const [kx, ky] = [sx + l1 * Math.cos(first), sy + l1 * Math.sin(first)];
      this.bone(limb.upper, sx, sy, first, limb.angles[0], k);
      this.bone(limb.lower, kx, ky, Math.atan2(ey - ky, ex - kx), limb.angles[1], k);
    });
  }

  /** Points a bone from its rest angle to `angle`, stretched `k` times along its own length. */
  private bone(part: number, x: number, y: number, angle: number, rest: number, k: number) {
    const [ca, sa, cr, sr] = [Math.cos(angle), Math.sin(angle), Math.cos(rest), Math.sin(rest)];
    this.world.set([ca * k * cr + sa * sr, sa * k * cr - ca * sr, ca * k * sr - sa * cr, sa * k * sr + ca * cr, x, y], part * 6);
  }

  /** A damped pendulum hung from the part's pivot, pushed around by how the pivot moves. */
  private swing(run: JiggleRun, x: number, y: number, parentTurn: number, ownTurn: number): number {
    const j = this.doc.parts[run.part].jiggle!;
    const step = Math.atan2(Math.sin(parentTurn - run.turn), Math.cos(parentTurn - run.turn));
    // Put somewhere else rather than moved there, so nothing pulled at it on the way.
    if (run.x.length === 2 && Math.hypot(x - run.x[1], y - run.y[1]) > Math.max(...this.doc.size) * LEAP) [run.x, run.y] = [[], []];
    if (run.x.length === 2) {
      const ax = (x - 2 * run.x[1] + run.x[0]) / (TICK * TICK);
      const ay = (y - 2 * run.y[1] + run.y[0]) / (TICK * TICK);
      const direction = parentTurn + ownTurn + run.angle + j.angle;
      const push = (ay * Math.cos(direction) - ax * Math.sin(direction)) / j.length + (step - run.turnStep) / (TICK * TICK);
      run.speed += (-j.stiffness * run.angle - j.damping * run.speed - j.amount * push) * TICK;
      run.angle += run.speed * TICK;
      run.x.shift();
      run.y.shift();
    }
    run.turnStep = run.x.length === 0 ? 0 : step;
    run.turn = parentTurn;
    run.x.push(x);
    run.y.push(y);
    const limit = (j.limit * Math.PI) / 180;
    return limit * Math.tanh(run.angle / limit);
  }
}

/** The same character playing one motion by itself, for scrubbing, filmstrips and checks. */
export function solo(doc: Doc, motion: number): Doc {
  return {
    ...doc,
    // A number that the app sets would read 0 here, which is wrong whatever plays. What a motion counts to has to be there too.
    drives: doc.motions[motion].tracks.some((t) => doc.slots[t.slot].prop === DRIVEN) ? doc.drives : doc.drives.filter((d) => doc.slots[d.slot].prop === NUMBER),
    layers: [{ id: "solo", start: 0, on: [], states: [{ id: doc.motions[motion].id, motion, then: -1, fade: 0, on: [], when: [] }] }],
  };
}
