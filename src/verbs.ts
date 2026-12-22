import type { Beat, Rig, SourceEase } from "./source.ts";

/** What a verb can do to the timeline. `to` moves a property from wherever it is at `start`. */
export interface Stage {
  rig: Rig;
  /** Average leg length, or 0 for a character without legs. */
  legs: number;
  to(prop: string, start: number, end: number, value: number, ease?: SourceEase): void;
  /** Every property this motion has moved away from rest so far. */
  displaced(): string[];
  rest(prop: string): number;
}

export interface Verb {
  /** Default length in seconds. */
  for: number;
  /** The beat fields it understands, with defaults. */
  options: Partial<Record<"amount" | "height" | "angle" | "times", number>>;
  /** Rig roles it needs unless the beat names a `part`. */
  needs: (keyof Rig)[];
  help: string;
  /** When a pose given with the verb should be reached. Default: at the end. */
  peak?(start: number, end: number): number;
  run(stage: Stage, beat: Required<Pick<Beat, "amount" | "height" | "angle" | "times">>, start: number, end: number, targets: string[]): void;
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
        stage.to(prop, start, end, stage.rest(prop), /\.(x|y|rotate|scaleX|scaleY)$/.test(prop) ? { spring: times } : "out");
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
};
