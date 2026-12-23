import type { Beat, Rig, SourceEase, Vec } from "./source.ts";
import { TICK } from "./player.ts";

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
  /** The steps that a motion takes, if it walks or runs. */
  steps(motion: string): Steps | undefined;
  /** Says how far the ground goes from this moment until it stands or is at full speed, and how long that takes. */
  slows(time: number, ground: Slowing): void;
}

/** The ground slows down evenly to a stop, or gets up to speed from one. To the left is below 0. */
export interface Slowing {
  time: number;
  distance: number;
  starts?: boolean;
}

/** A beat that walks or runs, as a motion in this file plays it. */
export interface Steps {
  gait: keyof typeof GAITS;
  /** When the first round starts, and how long each takes. */
  at: number;
  for: number;
  /** 0 for what suits the legs. */
  distance: number;
  height: number;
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
  /** For a verb that takes as long as it takes. */
  lasts?(stage: Pick<Stage, "foot" | "steps">, beat: Beat, feet: string[]): number | undefined;
  run(stage: Stage, beat: Required<Pick<Beat, "amount" | "height" | "angle" | "distance" | "times">> & Pick<Beat, "ease" | "after" | "before" | "foot">, start: number, end: number, targets: string[]): void;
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

/** For two feet, and for four. A trot takes four. */
export const GAITS = {
  walk: [
    { stance: 0.6, strike: 20, push: 42, stride: 1.9, lift: 0.1, bob: 0.05, low: 0.1 },
    { stance: 0.64, strike: 8, push: 34, stride: 1.5, lift: 0.12, bob: 0.015, low: 0.1, rock: [1.2, 0.2] },
  ],
  trot: [
    undefined,
    { stance: 0.44, strike: 4, push: 40, stride: 2.25, lift: 0.22, bob: 0.045, low: 0.2, falls: [0, 0, 0.5, 0.5], rock: [0.8, 0.2] },
  ],
  run: [
    { stance: 0.36, strike: 8, push: 50, stride: 2.9, lift: 0.34, bob: 0.08, low: 0.16 },
    { stance: 0.26, strike: 4, push: 44, stride: 3.2, lift: 0.3, bob: 0.06, low: 0.14, falls: [0, 0.55, 0.1, 0.45], rock: [6, 0.17], arch: [8, 0.92] },
  ],
} satisfies Record<string, [Gait | undefined, Gait]>;

const gaitFor = (name: keyof typeof GAITS, feet: number): Gait => GAITS[name][feet === 4 ? 1 : 0]!;

/** How far into its own round each foot is when a round starts. */
const phase = ({ falls }: Gait, feet: number, n: number) => (falls ? 1 - falls[n] : n / feet);

/** The share of a round after which a foot comes down. */
const landing = (gait: Gait, feet: number, n: number) => { const p = 1 - phase(gait, feet, n); return p > 1 - 1e-9 ? 0 : p; };

/** When a foot comes down in each round of a motion, in seconds. */
export const lands = (steps: Steps, feet: string[], foot: string) => steps.at + landing(gaitFor(steps.gait, feet.length), feet.length, feet.indexOf(foot)) * steps.for;

interface Step {
  x: number;
  y: number;
  angle: number;
}

/** How a figure seen from the side moves its feet, and what that does to the rest of it. */
function stepping(foot: Stage["foot"], gait: Gait, options: { distance: number; height: number }, feet: string[]) {
  const { stance, strike, push, stride, lift, bob, low, rock = [0, 0], arch = [0, 0] } = gait;
  const shapes = feet.map((id) => foot(id));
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
    const at = (at: number): Step => {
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
    return { at, ahead, flat, under };
  });

  const wave = (p: number) => bob * long * Math.cos(4 * Math.PI * (p - low));
  const once = ([degrees, at]: [number, number], p: number) => degrees * Math.cos(2 * Math.PI * (p - at));
  const ahead = Math.sign(shapes.reduce((sum, { sole }) => sum + Math.max(...sole.map(([x]) => x)) + Math.min(...sole.map(([x]) => x)), 0)) || 1;
  const rocks = (p: number) => -ahead * once(rock, p);
  // A round back brings its two ends down and closer together.
  const bends = ({ on, hip }: (typeof shapes)[number], p: number) => (on && hip ? once(arch, p) * Math.sign(hip[0] - on.at[0]) : 0);
  const backs = new Map(shapes.flatMap((shape) => (shape.on && arch[0] ? [[shape.on.id, shape]] : [])));

  /** What a foot asks of its leg, with the body and the back moved by a part of what a round does to them. */
  const pose = (n: number, { x, y, angle }: Step, p: number, share = 1) => {
    const { hip, on, body: middle, heel, leg } = shapes[n];
    const top = hip && on && middle ? swung(swung(hip, on.at, bends(shapes[n], p) * share), middle, rocks(p) * share) : hip;
    let [end, lean]: [Vec, number] = [[x, y], 0];
    if (heel && top && hip) {
      // The bone up to the heel leans the way the whole leg does, and more as the toes push off.
      lean = ((Math.atan2(top[0] - x, y - top[1]) - Math.atan2(hip[0], -hip[1])) * 180) / Math.PI + angle * 0.4;
      const [dx, dy] = swung(heel.top, [0, 0], lean);
      end = [x + dx, y + dy];
    }
    // How far the body has to come down for the leg to reach.
    const low = top && leg ? end[1] - Math.sqrt(Math.max(0, (leg * 0.998) ** 2 - (end[0] - top[0]) ** 2)) - top[1] : -Infinity;
    return { x, y, angle, lean, low };
  };
  const COUNT = 32;
  const rounds = Array.from({ length: COUNT }, (_, k) => k / COUNT);
  const step = (n: number, p: number) => pose(n, paths[n].at(p + phase(gait, feet.length, n)), p);
  // Low enough for each leg to reach its foot all the way through.
  const drop = Math.max(0, ...feet.flatMap((_, n) => rounds.map((p) => step(n, p).low - wave(p))));

  /** Every property of a moment, with the feet as they are given. */
  const props = (body: string, p: number, sunk: number, steps: ReturnType<typeof pose>[], share = 1): [string, number][] => [
    [`${body}.y`, sunk],
    ...(rock[0] ? [[`${body}.rotate`, rocks(p) * share] as [string, number]] : []),
    ...[...backs].map(([id, shape]): [string, number] => [`${id}.rotate`, bends(shape, p) * share]),
    ...feet.flatMap((foot, n): [string, number][] => {
      const { x, y, angle, lean } = steps[n];
      const { heel } = shapes[n];
      return [[`${foot}.x`, x], [`${foot}.y`, y], [`${foot}.rotate`, angle], ...(heel ? [[`${heel.id}.rotate`, lean - angle] as [string, number]] : [])];
    }),
  ];
  return { COUNT, distance, height, paths, pose, step, props, sunk: (p: number) => drop + wave(p) };
}

/**
 * One round of steps on the spot, for a figure seen from the side. While a foot is down it moves
 * back with the ground, and rolls from the heel over the toes without slipping.
 */
const steps = (name: keyof typeof GAITS): Verb["run"] => (stage, options, start, end, [body, ...feet]) => {
  const { COUNT, step, props, sunk } = stepping(stage.foot, gaitFor(name, feet.length), options, feet);
  for (let k = 1; k <= COUNT; k++) {
    const [from, to] = [k - 1, k].map((n) => start + ((end - start) * n) / COUNT);
    const p = k / COUNT;
    for (const [prop, value] of props(body, p, sunk(p), feet.map((_, n) => step(n, p)))) stage.to(prop, from, to, value, "linear");
  }
};

/** The paths of the feet, all measured as if they went to the right. */
const forward = ({ paths }: ReturnType<typeof stepping>) => paths.map(({ at, ahead, under, flat }) => ({
  flat, under: (angle: number) => under(angle),
  at: (p: number): Step => { const { x, y, angle } = at(p); return { x: x * ahead, y, angle: angle * ahead }; },
  out: ({ x, y, angle }: Step): Step => ({ x: x * ahead, y, angle: angle * ahead }),
  /** How far the ankle goes on while the foot rolls from an angle until it is flat. */
  roll: (angle: number) => Array.from({ length: 16 }, (_, k) => (under(angle * ((k + 0.5) / 16)) * -angle * Math.PI) / 180 / 16).reduce((a, b) => a + b, 0),
}));

/**
 * The way from standing still into a round of steps. The ground gets up to speed evenly. The foot that ends up
 * furthest back pushes off from where it stood, and the others swing from there to where the round needs them.
 */
function starting(foot: Stage["foot"], { gait: name, for: round, ...options }: Steps, feet: string[]) {
  const gait = gaitFor(name, feet.length);
  const { stance, strike } = gait;
  const moves = stepping(foot, gait, options, feet);
  const { COUNT, distance, height, paths, pose, props, sunk } = moves;
  const speed = distance / round;
  const swing = (1 - stance) * round;
  const legs = forward(moves).map((way, n) => {
    const p = phase(gait, feet.length, n) % 1;
    const down = p <= stance;
    /** How far behind the ankle a foot stands that is as far through its time on the ground. */
    const behind = (p: number) => { const { x, angle } = way.at(p); return -x - way.roll(angle); };
    /** How long before the end it was last lifted, and when it comes down after that. */
    const lifted = down ? p * round + swing : (p - stance) * round;
    const c = lifted + behind(stance) / speed;
    return { way, p, down, behind, lifted, lands: down ? p * round : 0, most: c + Math.sqrt(c * c - lifted * lifted) };
  });
  const most = Math.min(...legs.map(({ most }) => most));
  // One that is down when the round starts may have stood there all along, if that leaves the others time to take their step.
  const stood = legs.map(({ down, p, behind }) => (down && p ? (2 * behind(p)) / speed : 0));
  const ready = (time: number, n: number) => time > 0 && time <= most && legs.every(({ down, lands }, k) => k === n || !down || time - lands > swing * 0.6);
  const quickest = Math.min(...stood.filter(ready));
  const stays = stood.indexOf(quickest);
  // The next state takes over at a step of the player, and the ground doesn't wait for it. A hair before that, whichever way it gets rounded.
  const time = Math.round(Math.min(quickest, most) / TICK) * TICK - 1e-5;
  const gone = (t: number) => (speed * t * t) / (2 * time);

  const spans = legs.map(({ way, p, behind, lifted, lands }, n) => {
    // The heel comes up as it does in the round, but less the sooner the foot leaves, when it isn't far behind yet.
    const stands = (until: number, last: number, share = 1) => (t: number): Step => {
      const q = last - Math.max((until - t) / round, (1 - t / until) * stance * 0.4);
      const angle = q > 0 ? Math.max(0, way.at(q).angle) * share : 0;
      return { x: -gone(t) - way.roll(angle), y: way.flat - way.under(angle), angle };
    };
    if (n === stays) return [{ from: 0, at: stands(time, p) }];
    const from = Math.max(0, time - lifted);
    const until = time - lands;
    const before = stands(time - lifted, stance, gone(time - lifted) / behind(stance));
    const begun = from ? before(from) : { x: 0, y: 0, angle: 0 };
    const leaving = from ? (begun.x - before(from - 1e-4).x) / 1e-4 : 0;
    const to = p <= stance ? 1 : p;
    const last = way.at(p);
    const d = until - from;
    // It comes down where the ground takes it to its place in the round.
    const [x1, arriving] = p <= stance
      ? [last.x + way.roll(last.angle) + gone(time) - gone(until) - way.roll(-strike), (-speed * until) / time]
      : [last.x, (last.x - way.at(p - 1e-4).x) / (1e-4 * round)];
    const spans = [{ from, at: (t: number): Step => {
      const u = Math.min(1, (t - from) / d);
      const q = stance + (to - stance) * u;
      const angle = way.at(Math.min(q, 1 - 1e-9)).angle + (begun.angle - way.at(stance).angle) * (1 - smooth(u));
      const x = (2 * u ** 3 - 3 * u ** 2 + 1) * begun.x + (u ** 3 - 2 * u ** 2 + u) * d * leaving + (3 * u ** 2 - 2 * u ** 3) * x1 + (u ** 3 - u ** 2) * d * arriving;
      return { x, y: way.flat - way.under(angle) - height * Math.sin(Math.PI * Math.min(1, (q - stance) / (1 - stance))) ** 1.3, angle };
    } }];
    if (from) spans.unshift({ from: 0, at: before });
    if (lands) spans.push({ from: until, at: (t) => {
      const { y, angle } = way.at(p - (time - t) / round);
      return { x: last.x + way.roll(last.angle) + gone(time) - gone(t) - way.roll(angle), y, angle };
    } });
    return spans;
  });
  const moments = [...Array.from({ length: Math.ceil((time / round) * COUNT) }, (_, k) => time - (k * round) / COUNT), ...spans.flat().map(({ from }) => from)]
    .sort((a, b) => a - b).filter((t, k, all) => !k || t - all[k - 1] > 1e-3);
  const ways = legs.map(({ way }) => way);
  return {
    length: time, ground: { time, distance: -paths[0].ahead * gone(time), starts: true },
    frames: (body: string) => moments.map((t) => {
      const p = 1 - (time - t) / round;
      const share = smooth(t / time);
      const steps = spans.map((list, n) => pose(n, ways[n].out(list.findLast(({ from }) => from <= t + 1e-9)!.at(t)), p, share));
      return { t, props: props(body, p, Math.max(sunk(p) * share, ...steps.map(({ low }) => low)), steps, share) };
    }),
  };
}

/**
 * The way from a round of steps to standing still, from the moment that one foot comes down. The ground slows
 * down evenly under the feet that are on it. The others swing on, each to where the ground will bring it home.
 */
function stopping(foot: Stage["foot"], { gait: name, for: round, ...options }: Steps, feet: string[], first: number) {
  const gait = gaitFor(name, feet.length);
  const { stance, strike } = gait;
  const moves = stepping(foot, gait, options, feet);
  const { COUNT, distance, height, paths, pose, props, sunk } = moves;
  const start = landing(gait, feet.length, first);
  const speed = distance / round;
  const ways = forward(moves);
  const front = ways[first].at(0).x + ways[first].roll(-strike);
  // Walking, the foot in front stays where it is, and the ground takes it home. That is too sudden for a run, which takes another step with it.
  const time = stance >= 0.5 ? (2 * front) / speed : round;
  const pace = (t: number) => Math.max(0, 1 - t / time);
  const left = (t: number) => (speed * time * pace(t) ** 2) / 2;
  /** Whether a foot that comes down now has taken its last step. */
  const last = (t: number) => left(t) <= front * 1.25;

  const spans = ways.map((way, n) => {
    const spans: { from: number; at(t: number): Step }[] = [];
    let [from, p] = [0, (start + phase(gait, feet.length, n)) % 1];
    if (p > 1 - 1e-9) p = 0;
    const settled = stance * 0.17 * round;
    while (p || !last(from)) {
      const [since, begun] = [from, p];
      const along = (t: number) => begun + (t - since) / round;
      if (p < stance) {
        spans.push({ from, at: (t) => { const step = way.at(along(t)); return { ...step, x: step.x + speed * (t - since) - (left(since) - left(t)) }; } });
        from += (stance - p) * round;
        p = stance;
        continue;
      }
      const until = from + (1 - p) * round;
      const before = spans.at(-1)?.at ?? ((t: number) => way.at(along(t)));
      const leaving = (before(from).x - before(from - 1e-4).x) / 1e-4;
      const flatter = last(until) ? strike * (1 - pace(until)) : 0;
      const [x0, x1] = [before(from).x, last(until) ? left(until) - way.roll(flatter - strike) : way.at(0).x];
      const higher = height * (since ? 0.5 + pace(since) / 2 : 1);
      const d = until - from;
      spans.push({ from, at: (t) => {
        const u = Math.min(1, (t - since) / d);
        const q = Math.min(1, (along(t) - stance) / (1 - stance));
        const angle = way.at(Math.min(along(t), 1 - 1e-9)).angle + flatter * smooth(u);
        const x = (2 * u ** 3 - 3 * u ** 2 + 1) * x0 + (u ** 3 - 2 * u ** 2 + u) * d * leaving + (3 * u ** 2 - 2 * u ** 3) * x1 - (u ** 3 - u ** 2) * d * speed * pace(until);
        return { x, y: way.flat - way.under(angle) - higher * Math.sin(Math.PI * q) ** 1.3, angle };
      } });
      [from, p] = [until, 0];
    }
    const landed = from;
    const tilt = strike * pace(landed);
    const stands = (t: number): Step => { const angle = -tilt * (1 - smooth((t - landed) / settled)); return { x: left(t) - way.roll(angle), y: way.flat - way.under(angle), angle }; };
    return [...spans, { from, at: stands }, { from: from + settled, at: stands }];
  });
  const length = Math.max(time, ...spans.map((list) => list.at(-1)!.from));
  const moments = [...Array.from({ length: Math.ceil((length / round) * COUNT) }, (_, k) => (k * round) / COUNT), ...spans.flat().map(({ from }) => from), time, length]
    .sort((a, b) => a - b).filter((t, k, all) => !k || t - all[k - 1] > 1e-3);
  return {
    length, ground: { time, distance: -paths[first].ahead * left(0) },
    frames: (body: string) => moments.map((t) => {
      const p = start + t / round;
      const share = 1 - smooth(t / length);
      const steps = spans.map((list, n) => pose(n, ways[n].out(list.findLast(({ from }) => from <= t + 1e-9)!.at(t)), p, share));
      return { t, props: props(body, p, Math.max(sunk(p) * share, ...steps.map(({ low }) => low)), steps, share) };
    }),
  };
}

function play(stage: Stage, start: number, frames: { t: number; props: [string, number][] }[]) {
  for (const [prop, value] of frames[0].props) stage.from([prop], start, value);
  frames.slice(1).forEach(({ t, props }, k) => props.forEach(([prop, value]) => stage.to(prop, start + frames[k].t, start + t, value, "linear")));
}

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
    run: steps("walk"),
  },
  trot: {
    for: 0.56,
    options: { distance: 0, height: 0 },
    needs: ["body", "feet"],
    help: "The same for four feet only, between a walk and a run: the two legs that lie across from each other go together. It is how most animals get along, and short legs look best at it. The ground goes back by \"distance\", 2.25 times the length of a leg if you don't say.",
    run: steps("trot"),
  },
  run: {
    for: 0.6,
    options: { distance: 0, height: 0 },
    needs: ["body", "feet"],
    help: "The same at a run: both feet leave the ground between steps. With four feet it is a gallop, the hind feet together and then the front ones, with a back that bends. The ground goes back by \"distance\", 2.9 times the length of a leg if you don't say, and 3.2 times with four feet.",
    run: steps("run"),
  },
  stop: {
    for: 0.5,
    options: {},
    needs: ["body", "feet"],
    help: "The last steps of a walk, a trot or a run, from the moment that a \"foot\" comes down until all of them stand. The ground slows down evenly in the meantime. \"after\" is the motion it follows, \"walk\" if you don't say. Takes as long as it takes.",
    lasts: ({ foot, steps }, beat, feet) => {
      const walk = steps(beat.after ?? "walk");
      return walk && feet.includes(beat.foot!) ? stopping(foot, walk, feet, feet.indexOf(beat.foot!)).length : undefined;
    },
    run(stage, { after = "walk", foot }, start, end, [body, ...feet]) {
      const walk = stage.steps(after);
      if (!walk || !feet.includes(foot!)) return;
      const { ground, frames } = stopping(stage.foot, walk, feet, feet.indexOf(foot!));
      stage.slows(start, ground);
      play(stage, start, frames(body));
    },
  },
  start: {
    for: 0.4,
    options: {},
    needs: ["body", "feet"],
    help: "The first steps of a walk, a trot or a run, from standing still until the round of steps begins. The ground gets up to speed evenly in the meantime. \"before\" is the motion that follows, \"walk\" if you don't say. Takes as long as it takes.",
    lasts: ({ foot, steps }, beat, feet) => {
      const walk = steps(beat.before ?? "walk");
      return walk && feet.length ? starting(foot, walk, feet).length : undefined;
    },
    run(stage, { before = "walk" }, start, end, [body, ...feet]) {
      const walk = stage.steps(before);
      if (!walk) return;
      const { ground, frames } = starting(stage.foot, walk, feet);
      stage.slows(start, ground);
      play(stage, start, frames(body));
    },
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
