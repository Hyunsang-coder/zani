import type { Beat, Rig, SourceEase } from "./source.ts";

/** The parts that a name such as "dot#" stands for: dot1, dot2 and so on, in the order of their numbers. */
export function numbered(name: string, ids: Iterable<string>): string[] {
  const stem = name.slice(0, -1);
  const number = (id: string) => (id.startsWith(stem) && /^\d+$/.test(id.slice(stem.length)) ? Number(id.slice(stem.length)) : -1);
  return [...ids].filter((id) => number(id) >= 0).sort((a, b) => number(a) - number(b));
}

/** What a verb can do to the timeline. `to` moves a property from wherever it is at `start`. */
export interface Stage {
  rig: Rig;
  /** Average leg length, or 0 for a character without legs. */
  legs: number;
  to(prop: string, start: number, end: number, value: number, ease?: SourceEase): void;
  /** Puts properties at a value from this moment, or from the beginning if nothing has moved any of them before. */
  from(props: string[], time: number, value: number): void;
  /** Where a property is by the end of everything so far. */
  now(prop: string): number;
  /** Every property this motion has moved away from rest so far. */
  displaced(): string[];
  rest(prop: string): number;
  /** How much brings a property back to where it was, such as 360 degrees. 0 if it never comes round. */
  lap(prop: string): number;
}

export interface Verb {
  /** Default length in seconds. */
  for: number;
  /** The beat fields it understands, with defaults. */
  options: Partial<Record<"amount" | "height" | "angle" | "times", number>>;
  /** Rig roles it needs unless the beat names a `part`. */
  needs: (keyof Rig)[];
  help: string;
  /** Whether the beat's own ease is for the verb too, and not just for a pose given with it. */
  eased?: boolean;
  /** When a pose given with the verb should be reached. Default: at the end. */
  peak?(start: number, end: number): number;
  run(stage: Stage, beat: Required<Pick<Beat, "amount" | "height" | "angle" | "times">> & Pick<Beat, "ease">, start: number, end: number, targets: string[]): void;
}

export const EASES: Record<string, number[] | undefined> = {
  linear: undefined,
  hold: [],
  in: [0.5, 0, 0.9, 0.5],
  out: [0.1, 0.5, 0.3, 1],
  inOut: [0.45, 0, 0.35, 1],
  sineIn: [0.12, 0, 0.39, 0],
  sineOut: [0.61, 1, 0.88, 1],
  sine: [0.37, 0, 0.63, 1],
  overshoot: [0.34, 1.56, 0.64, 1],
  /** Exact parabolas, so a rise and a fall together are a real ballistic arc. */
  rise: [1 / 3, 2 / 3, 2 / 3, 1],
  fall: [1 / 3, 0, 2 / 3, 1 / 3],
};

export function resolveEase(ease: SourceEase): number[] | undefined {
  if (typeof ease === "string") return EASES[ease];
  if (Array.isArray(ease)) return ease;
  return [2 * Math.PI * ease.spring, 5];
}

/** Squash or stretch one part while keeping its volume, as if it were round. */
function squash(stage: Stage, part: string, start: number, end: number, height: number, ease: SourceEase) {
  stage.to(`${part}.scaleY`, start, end, height, ease);
  stage.to(`${part}.scaleX`, start, end, 1 / Math.sqrt(height), ease);
}

/** Rest, or for something that has gone right round, the nearest full round. */
const home = (stage: Stage, prop: string) => (stage.lap(prop) ? stage.lap(prop) * Math.round(stage.now(prop) / stage.lap(prop)) : stage.rest(prop));

const takeoff = (start: number, end: number) => start + Math.min(0.09, (end - start) * 0.2);

const crouch: Verb["run"] = (stage, { amount }, start, end, [body]) => {
  squash(stage, body, start, end, 1 - amount, "out");
  if (stage.legs) stage.to(`${body}.y`, start, end, amount * stage.legs, "out");
};

export const VERBS: Record<string, Verb> = {
  anticipate: {
    for: 0.24,
    options: { amount: 0.16 },
    needs: ["body"],
    help: "Crouches before a move: body squashes and sinks, knees bend, feet stay put.",
    run: crouch,
  },
  jump: {
    for: 0.56,
    options: { height: 80, amount: 0.12 },
    needs: ["root", "body"],
    help: "Pushes off, then flies on a true ballistic arc, stretching at speed.",
    peak: (start, end) => (takeoff(start, end) + end) / 2,
    run(stage, { height, amount }, start, end, [root, body]) {
      const off = takeoff(start, end);
      const at = (u: number) => off + (end - off) * u;
      // The body straightens before the feet leave, so the launch has something behind it.
      squash(stage, body, start, off, 1 + amount, "in");
      if (stage.legs) stage.to(`${body}.y`, start, off, 0, "in");
      stage.to(`${root}.y`, off, at(0.5), -height, "rise");
      stage.to(`${root}.y`, at(0.5), end, 0, "fall");
      squash(stage, body, off, at(0.5), 1, "sine");
      squash(stage, body, at(0.6), at(0.95), 1 + amount, "sineIn");
      const { shadow, feet = [] } = stage.rig;
      // Feet the pose has tilted come level again in time to land.
      for (const foot of feet) if (stage.displaced().includes(`${foot}.rotate`)) stage.to(`${foot}.rotate`, at(0.66), at(0.97), 0);
      if (!shadow) return;
      const size = Math.max(0.5, 1 - height / 300);
      for (const prop of [`${shadow}.scaleX`, `${shadow}.scaleY`]) {
        stage.to(prop, off, at(0.5), size, "rise");
        stage.to(prop, at(0.5), end, 1, "fall");
      }
    },
  },
  squash: {
    for: 0.09,
    options: { amount: 0.22 },
    needs: ["body"],
    help: "Takes an impact: a fast crouch. Follow it with settle.",
    run: crouch,
  },
  settle: {
    for: 0.55,
    options: { times: 1.5 },
    needs: [],
    help: "Returns everything this motion moved to rest with a damped wobble.",
    run(stage, { times }, start, end) {
      // Only movement wobbles. A mouth or a fade that overshot would turn inside out.
      for (const prop of stage.displaced())
        stage.to(prop, start, end, home(stage, prop), /\.(x|y|rotate|scaleX|scaleY)$/.test(prop) ? { spring: times } : "out");
    },
  },
  hold: {
    for: 0.2,
    options: {},
    needs: [],
    help: "Waits.",
    run() {},
  },
  blink: {
    for: 0.17,
    options: { amount: 0.92 },
    needs: ["eyes"],
    help: "Closes and opens the eyes.",
    run(stage, { amount }, start, end, eyes) {
      const span = end - start;
      for (const eye of eyes) {
        stage.to(`${eye}.scaleY`, start, start + span * 0.4, 1 - amount, "in");
        stage.to(`${eye}.scaleY`, start + span * 0.52, end, 1, "out");
      }
    },
  },
  breathe: {
    for: 2.4,
    options: { amount: 0.025, times: 1 },
    needs: ["body"],
    help: "Swells and relaxes. Loops cleanly.",
    run(stage, { amount, times }, start, end, [body]) {
      const cycle = (end - start) / times;
      for (let i = 0; i < times; i++) {
        const t = start + i * cycle;
        squash(stage, body, t, t + cycle / 2, 1 + amount, "sine");
        squash(stage, body, t + cycle / 2, t + cycle, 1, "sine");
      }
    },
  },
  sway: {
    for: 2.4,
    options: { angle: 3, times: 1 },
    needs: ["body"],
    help: "Rocks from side to side. Loops cleanly.",
    run(stage, { angle, times }, start, end, [body]) {
      const cycle = (end - start) / times;
      for (let i = 0; i < times; i++) {
        const t = start + i * cycle;
        stage.to(`${body}.rotate`, t, t + cycle / 4, angle, "sineOut");
        stage.to(`${body}.rotate`, t + cycle / 4, t + (cycle * 3) / 4, -angle, "sine");
        stage.to(`${body}.rotate`, t + (cycle * 3) / 4, t + cycle, 0, "sineIn");
      }
    },
  },
  shake: {
    for: 0.45,
    options: { angle: 10, times: 3 },
    needs: ["body"],
    help: "Quick side-to-side rotation that dies away.",
    run(stage, { angle, times }, start, end, [part]) {
      const swings = Math.max(1, Math.round(times * 2));
      const step = (end - start) / (swings + 1);
      for (let i = 0; i < swings; i++) {
        const value = angle * (1 - i / swings) * (i % 2 ? -1 : 1);
        stage.to(`${part}.rotate`, start + i * step, start + (i + 1) * step, value, "sine");
      }
      stage.to(`${part}.rotate`, end - step, end, 0, "sine");
    },
  },
  pop: {
    for: 0.38,
    options: {},
    needs: ["body"],
    help: "Appears: grows from nothing and overshoots a little. Hidden until it starts. Follow with vanish to hide it again.",
    run(stage, _, start, end, [part]) {
      stage.from([`${part}.scaleX`, `${part}.scaleY`, `${part}.opacity`], start, 0);
      for (const prop of ["scaleX", "scaleY"]) stage.to(`${part}.${prop}`, start, end, 1, "overshoot");
      stage.to(`${part}.opacity`, start, start + (end - start) * 0.3, stage.rest(`${part}.opacity`) || 1, "out");
    },
  },
  vanish: {
    for: 0.2,
    options: {},
    needs: ["body"],
    help: "Disappears: shrinks to nothing, quicker than it came.",
    run(stage, _, start, end, [part]) {
      for (const prop of ["scaleX", "scaleY"]) stage.to(`${part}.${prop}`, start, end, 0, "in");
      stage.to(`${part}.opacity`, start + (end - start) * 0.5, end, 0, "in");
    },
  },
  draw: {
    for: 0.4,
    options: {},
    needs: ["body"],
    help: "Draws a stroke from its first point to its last, as a pen would. Hidden until it starts. Takes an ease.",
    eased: true,
    run(stage, { ease }, start, end, [part]) {
      stage.from([`${part}.start`, `${part}.end`], start, 0);
      stage.to(`${part}.end`, start, end, 1, ease ?? "inOut");
    },
  },
  count: {
    for: 0.9,
    options: {},
    needs: ["body"],
    help: "Brings in what drives set, from the low end of their range to where the app has it: numbers count up, bars grow, rings fill. For a part and everything in it. At 0 until it starts. Takes an ease.",
    eased: true,
    run(stage, { ease }, start, end, [part]) {
      stage.from([`${part}.driven`], start, 0);
      // Slowing down more than this, a small number stands still at the end while a ring creeps on.
      stage.to(`${part}.driven`, start, end, 1, ease ?? "sineOut");
    },
  },
  spin: {
    for: 0.9,
    options: { angle: 360 },
    needs: ["body"],
    help: "Turns at a steady speed. Loops cleanly after full turns. Mark a loader \"essential\" so that it still turns with reduced motion.",
    run(stage, { angle }, start, end, [part]) {
      stage.to(`${part}.rotate`, start, end, stage.now(`${part}.rotate`) + angle, "linear");
    },
  },
  pulse: {
    for: 0.5,
    options: { amount: 0.08, times: 1 },
    needs: ["body"],
    help: "Grows a little and comes back, to draw the eye. Loops cleanly.",
    run(stage, { amount, times }, start, end, [part]) {
      const cycle = (end - start) / times;
      for (let i = 0; i < times; i++) {
        const t = start + i * cycle;
        for (const prop of ["scaleX", "scaleY"]) {
          stage.to(`${part}.${prop}`, t, t + cycle * 0.4, 1 + amount, "out");
          stage.to(`${part}.${prop}`, t + cycle * 0.4, t + cycle, 1, "sine");
        }
      }
    },
  },
};
