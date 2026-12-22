/** The file agents and people edit. Everything is in canvas coordinates, drawn in the rest pose. */
export interface Source {
  limber: 1;
  name: string;
  size: Vec;
  colors?: Record<string, string>;
  /** Back to front. */
  parts: SourcePart[];
  /** Which parts the motion verbs act on. */
  rig?: Rig;
  motions?: Record<string, SourceMotion>;
  inputs?: Record<string, "trigger" | boolean | number>;
  layers?: Record<string, SourceLayer>;
  drives?: SourceDrive[];
  taps?: Record<string, string>;
}

export type Vec = [number, number];

export interface Rig {
  root?: string;
  body?: string;
  eyes?: string[];
  feet?: string[];
  shadow?: string;
}

export type Shape = string | { ellipse: [number, number, number, number] } | { rect: number[] };

export type SourcePaint =
  | string
  | { linear: { from: Vec; to: Vec }; stops: [number, string][] }
  | { radial: { center: Vec; radius: number }; stops: [number, string][] };

export interface SourcePart {
  id: string;
  parent?: string;
  /** The point it rotates and scales around. Default: the centre of its shape. */
  pivot?: Vec;
  /** The far end of a bone or of something that jiggles. */
  tip?: Vec;
  /** Nudges the part and its children without redrawing them. */
  offset?: Vec;
  shape?: Shape;
  evenOdd?: boolean;
  fill?: SourcePaint;
  stroke?: { color: string; width: number; cap?: "round" | "butt"; join?: "round" | "miter" };
  opacity?: number;
  clip?: string;
  morphs?: Record<string, Shape>;
  /** Bends the shape along these parts instead of moving it rigidly. */
  bones?: string[];
  /** A two-bone arm or leg from a point on the parent to a hand or foot part. */
  limb?: { from: Vec; to: string; bend?: 1 | -1; slack?: number };
  jiggle?: boolean | { stiffness?: number; damping?: number; amount?: number; limit?: number };
}

export type SourceEase = string | [number, number, number, number] | { spring: number };

/** Values to reach. `part.fill` and `part.stroke` take colors, everything else takes numbers. */
export type Pose = Record<string, number | string>;

export interface Beat {
  /** A motion verb. See `verbs.ts`. */
  do?: string;
  /** Properties to reach by the end of the beat, such as {"head.rotate": 12}. */
  pose?: Pose;
  /** Start time. Default: when the previous beat ends. */
  at?: number;
  /** Length in seconds. */
  for?: number;
  ease?: SourceEase;
  /** Seconds each named part trails behind the rest. */
  lag?: Record<string, number>;
  part?: string;
  amount?: number;
  height?: number;
  angle?: number;
  times?: number;
  /** A name sent to the app when the beat starts, to time a sound or a haptic by. */
  send?: string;
}

export interface SourceMotion {
  loop?: boolean;
  duration?: number;
  beats?: Beat[];
  /** Raw keyframes: {"head.rotate": [[time, value, ease?], ...]}. */
  tracks?: Record<string, [number, number | string, SourceEase?][]>;
  /** Plays in full even for people who ask for reduced motion. For motion that carries meaning, such as a spinner. */
  essential?: boolean;
}

export interface SourceState {
  motion?: string;
  /** Where to go when the motion ends. */
  then?: string;
  /** Seconds to blend in. */
  fade?: number;
  on?: Record<string, string>;
  when?: { input: string; is?: number | boolean; above?: number; below?: number; to: string }[];
}

export interface SourceLayer {
  start: string;
  states: Record<string, SourceState>;
  /** Triggers that work from any state. */
  on?: Record<string, string>;
}

export interface SourceDrive {
  input: string;
  move: string;
  from: Vec;
  to: Vec | [string, string];
  smooth?: number;
}

export type Path = (string | number)[];

export interface Problem {
  level: "error" | "warning";
  path: Path;
  message: string;
}
