import type { Beat, Rig, SourceEase, Vec } from "./source.ts";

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
  /** How far a part has to go in a direction, in degrees, until it has left the canvas. */
  outOfSight(part: string, angle: number): number;
  /**
   * The outline of a foot around its pivot, and where its leg starts and how long that is, if it has one.
   * All places are measured from the pivot of the foot.
   */
  foot(part: string): {
    sole: Vec[];
    hip?: Vec;
    leg?: number;
    /** An animal's hind foot goes on up to a heel, where its leg ends. This is the bone in between. */
    heel?: { id: string; top: Vec };
    /** The half of the back that the leg hangs on, if there is one between it and the body. */
    on?: { id: string; at: Vec };
    body?: Vec;
  };
}

export interface Verb {
  /** Default length in seconds. */
  for: number;
  /** The beat fields it understands, with defaults. */
  options: Partial<Record<"amount" | "height" | "angle" | "distance" | "times", number>>;
  /** Rig roles it needs unless the beat names a `part`. */
  needs: (keyof Rig)[];
  help: string;
  /** Whether the beat's own ease is for the verb too, and not just for a pose given with it. */
  eased?: boolean;
  /** When a pose given with the verb should be reached. Default: at the end. */
  peak?(start: number, end: number): number;
  run(stage: Stage, beat: Required<Pick<Beat, "amount" | "height" | "angle" | "distance" | "times">> & Pick<Beat, "ease">, start: number, end: number, targets: string[]): void;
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

interface Gait {
  /** The share of a round that each foot spends on the ground. */
  stance: number;
  /** Degrees the toes point up when the heel comes down, and down when they push off. */
  strike: number;
  push: number;
  /** How far the ground goes by in one round, how high a foot is carried and how far the body bobs, in lengths of the leg. */
  stride: number;
  lift: number;
  bob: number;
  /** When the body is lowest: this long after a foot comes down, as a share of a round. */
  low: number;
  /** When each foot comes down, as a share of a round. Default: one after the other, at even times. */
  falls?: number[];
  /** How many degrees the body rocks, and each half of the back bends, and when the head is highest and the back roundest. */
  rock?: [degrees: number, at: number];
  arch?: [degrees: number, at: number];
}

const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

/** Where a place ends up when what it is on turns around a pivot. */
const swung = ([x, y]: Vec, [px, py]: Vec, degrees: number): Vec => {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return [px + (x - px) * cos - (y - py) * sin, py + (x - px) * sin + (y - py) * cos];
};

/**
 * One round of steps on the spot, for a figure seen from the side. While a foot is down it moves
 * back with the ground, and rolls from the heel over the toes without slipping.
 */
const steps = (two: Gait, four: Gait): Verb["run"] => (stage, options, start, end, [body, ...feet]) => {
  const COUNT = 32;
  const { stance, strike, push, stride, lift, bob, low, falls, rock = [0, 0], arch = [0, 0] } = feet.length === 4 ? four : two;
  const shapes = feet.map((id) => stage.foot(id));
  const long = Math.max(...shapes.map(({ leg, sole }) => leg ?? 3 * Math.max(...sole.map(([, y]) => y))));
  const distance = options.distance || stride * long;
  const height = options.height || lift * long;
  const paths = shapes.map(({ sole }) => {
    const reach = sole.map(([x]) => x);
    // The toes are on the longer side of the ankle.
    const ahead = Math.max(...reach) >= -Math.min(...reach) ? 1 : -1;
    const under = (angle: number) => {
      const a = (angle * ahead * Math.PI) / 180;
      return Math.max(...sole.map(([x, y]) => x * Math.sin(a) + y * Math.cos(a)));
    };
    const flat = under(0);
    const angle = (p: number) => {
      if (p < stance * 0.17) return -strike * (1 - smooth(p / (stance * 0.17)));
      if (p < stance) return push * Math.max(0, (p / stance - 0.6) / 0.4) ** 1.6;
      const q = (p - stance) / (1 - stance);
      return push + (push * 0.25) * Math.sin(Math.PI * Math.min(1, q / 0.4)) * (q < 0.4 ? 1 : 0) - (push + strike) * smooth((q - 0.05) / 0.85);
    };
    // Rolling moves the ankle on by its height over the ground for every bit it turns.
    const FINE = 240;
    const down = [0];
    for (let k = 1; k <= FINE; k++) {
      const [a, b] = [((k - 1) / FINE) * stance, (k / FINE) * stance].map(angle);
      down.push(down[k - 1] - (distance * stance) / FINE + (under((a + b) / 2) * (b - a) * Math.PI) / 180);
    }
    const middle = down[FINE] / 2;
    const speed = -distance * (1 - stance);
    const leaving = (down[FINE] - down[FINE - 1]) * (FINE / stance) * (1 - stance);
    return (at: number) => {
      const p = at % 1;
      const turned = angle(p);
      if (p <= stance) {
        const k = Math.min(FINE - 1, Math.floor((p / stance) * FINE));
        const x = down[k] + (down[k + 1] - down[k]) * ((p / stance) * FINE - k);
        return { x: (x - middle) * ahead, y: flat - under(turned), angle: turned * ahead };
      }
      const q = (p - stance) / (1 - stance);
      const x = (2 * q ** 3 - 3 * q ** 2 + 1) * down[FINE] + (q ** 3 - 2 * q ** 2 + q) * leaving + (q ** 3 - q ** 2) * speed;
      return { x: (x - middle) * ahead, y: flat - under(turned) - height * Math.sin(Math.PI * q) ** 1.3, angle: turned * ahead };
    };
  });

  const rounds = Array.from({ length: COUNT }, (_, k) => k / COUNT);
  const wave = (p: number) => bob * long * Math.cos(4 * Math.PI * (p - low));
  const phase = (n: number) => (falls ? 1 - falls[n] : n / feet.length);
  const once = ([degrees, at]: [number, number], p: number) => degrees * Math.cos(2 * Math.PI * (p - at));
  const ahead = Math.sign(shapes.reduce((sum, { sole }) => sum + Math.max(...sole.map(([x]) => x)) + Math.min(...sole.map(([x]) => x)), 0)) || 1;
  const rocks = (p: number) => -ahead * once(rock, p);
  // A round back brings its two ends down and closer together.
  const bends = ({ on, hip }: (typeof shapes)[number], p: number) => (on && hip ? once(arch, p) * Math.sign(hip[0] - on.at[0]) : 0);
  const pose = (n: number, p: number) => {
    const { x, y, angle } = paths[n](p + phase(n));
    const { hip, on, body: middle, heel } = shapes[n];
    const top = hip && on && middle ? swung(swung(hip, on.at, bends(shapes[n], p)), middle, rocks(p)) : hip;
    if (!heel || !top || !hip) return { x, y, angle, top, end: [x, y] as Vec, lean: 0 };
    // The bone up to the heel leans the way the whole leg does, and more as the toes push off.
    const lean = ((Math.atan2(top[0] - x, y - top[1]) - Math.atan2(hip[0], -hip[1])) * 180) / Math.PI + angle * 0.4;
    const [dx, dy] = swung(heel.top, [0, 0], lean);
    return { x, y, angle, top, end: [x + dx, y + dy] as Vec, lean };
  };
  // Low enough for each leg to reach its foot all the way through.
  const drop = Math.max(0, ...shapes.flatMap(({ leg }, n) => rounds.map((p) => {
    const { top, end: [x, y] } = pose(n, p);
    return top && leg ? y - Math.sqrt(Math.max(0, (leg * 0.998) ** 2 - (x - top[0]) ** 2)) - top[1] - wave(p) : 0;
  })));
  const backs = new Map(shapes.flatMap((shape) => (shape.on && arch[0] ? [[shape.on.id, shape]] : [])));
  for (let k = 1; k <= COUNT; k++) {
    const [from, to] = [k - 1, k].map((n) => start + ((end - start) * n) / COUNT);
    const p = k / COUNT;
    stage.to(`${body}.y`, from, to, drop + wave(p), "linear");
    if (rock[0]) stage.to(`${body}.rotate`, from, to, rocks(p), "linear");
    for (const [id, shape] of backs) stage.to(`${id}.rotate`, from, to, bends(shape, p), "linear");
    feet.forEach((foot, n) => {
      const { x, y, angle, lean } = pose(n, p);
      for (const [prop, value] of Object.entries({ x, y, rotate: angle })) stage.to(`${foot}.${prop}`, from, to, value, "linear");
      const { heel } = shapes[n];
      if (heel) stage.to(`${heel.id}.rotate`, from, to, lean - angle, "linear");
    });
  }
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
  walk: {
    for: 0.96,
    options: { distance: 0, height: 0 },
    needs: ["body", "feet"],
    help: "One round of two steps on the spot, or four with four feet, seen from the side: feet that roll from heel to toe and stay with the ground, knees that bend, a body that rises and falls. Loops cleanly. The ground goes back by \"distance\" in that time, 1.9 times the length of a leg if you don't say, and 1.5 times with four feet.",
    run: steps(
      { stance: 0.6, strike: 20, push: 42, stride: 1.9, lift: 0.1, bob: 0.05, low: 0.1 },
      { stance: 0.64, strike: 8, push: 34, stride: 1.5, lift: 0.12, bob: 0.015, low: 0.1, rock: [1.2, 0.2] },
    ),
  },
  run: {
    for: 0.6,
    options: { distance: 0, height: 0 },
    needs: ["body", "feet"],
    help: "The same at a run: both feet leave the ground between steps. With four feet it is a gallop, the hind feet together and then the front ones, with a back that bends. The ground goes back by \"distance\", 2.9 times the length of a leg if you don't say, and 3.2 times with four feet.",
    run: steps(
      { stance: 0.36, strike: 8, push: 50, stride: 2.9, lift: 0.34, bob: 0.08, low: 0.16 },
      { stance: 0.26, strike: 4, push: 44, stride: 3.2, lift: 0.3, bob: 0.06, low: 0.14, falls: [0, 0.55, 0.1, 0.45], rock: [6, 0.17], arch: [8, 0.92] },
    ),
  },
  drift: {
    for: 12,
    options: { distance: 0, angle: 0 },
    needs: ["body"],
    help: "Moves on and on at a steady speed, to the right or at an angle. Leaves the canvas on one side and comes back on the other. With a distance, such as the length of one wave, it starts over after that, which can't be seen in a pattern that repeats. Loops cleanly.",
    run(stage, { distance, angle }, start, end, [part]) {
      const [x, y] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
      const out = distance || stage.outOfSight(part, angle);
      const back = distance ? 0 : stage.outOfSight(part, angle + 180);
      const blink = 0.005;
      const turn = start + (end - start) * (out / (out + back));
      for (const [axis, by] of [["x", x], ["y", y]] as const) {
        if (Math.abs(by) < 1e-6) continue;
        const prop = `${part}.${axis}`;
        stage.to(prop, start, turn - blink, out * by, "linear");
        stage.to(prop, turn - blink, turn, -back * by, "hold");
        if (back) stage.to(prop, turn, end, 0, "linear");
      }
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
