/** The file agents and people edit. Everything is in canvas coordinates, drawn in the rest pose. */
export interface Source {
  format: 1;
  name: string;
  size: Vec;
  colors?: Record<string, string>;
  /** Moves to borrow: a built-in set such as "biped", or a file such as "./moves.json". */
  use?: (string | { from: string; only?: string[]; scale?: number })[];
  /** How the moves it borrows look: "natural" keeps its limbs their length, with elbows, and moves little. "bouncy" gives more. Without one, moves come as they were written. */
  style?: string;
  /** For a file of moves: what each style makes of them. */
  styles?: Record<string, Style>;
  /** The x that mirrored parts are mirrored around. Default: the middle of the canvas. */
  axis?: number;
  /** Back to front. */
  parts: SourcePart[];
  /** Drawings that take turns, such as faces: {"face": {"calm": ["smile"], "happy": ["grin"]}}. The first shows at rest. */
  looks?: Record<string, Record<string, string[] | { show: string[]; pose?: Pose }>>;
  /** Which parts the motion verbs act on. Default: the parts with the usual names. */
  rig?: Rig;
  motions?: Record<string, SourceMotion>;
  /** "trigger", or the value it starts with. Any other string is words for a text to show. */
  inputs?: Record<string, "trigger" | boolean | number | string | { value: number; smooth: number }>;
  layers?: Record<string, SourceLayer>;
  drives?: SourceDrive[];
  /** null takes a borrowed tap away. */
  taps?: Record<string, SourceTap | null>;
}

/** How much of a borrowed motion is left, from 0 to 1. */
export interface Style {
  /** How far arms get longer. */
  stretch: number;
  /** How far the body is squashed. */
  squash: number;
  /** How far the body, the head and the feet go and turn. */
  sway: number;
  /** For hoses that don't say so themselves: how far the bend of an arm spreads along it. 1 bends like rubber, and lower gives an elbow. */
  soft?: number;
  /** Motions that need a version of their own. */
  motions?: Record<string, SourceMotion>;
  /** The same for arms that are drawn behind the body, where a hand in front of the chest would be out of sight. */
  behind?: Record<string, SourceMotion>;
}

export type Vec = [number, number];

export interface Rig {
  root?: string;
  body?: string;
  eyes?: string[];
  feet?: string[];
  shadow?: string;
}

export type Shape = string | { ellipse: [number, number, number, number] } | { rect: number[] } | Along;

/** A shape that follows a hose: a tube when it has a width, a line when it doesn't. */
export interface Along {
  along: string;
  /** Which stretch of the hose, from 0 at its root to 1 at its end. */
  span?: Vec;
  width?: number | Vec;
  /** How round each end is: 1 is a half circle, 0 is cut straight. */
  ends?: Vec;
  /** Leaves the outline open at the root, so that a stroke doesn't cut the limb off from the body. */
  open?: boolean;
}

/** An arm, leg or tail that bends smoothly. */
export interface Hose {
  /** Its middle line at rest, from the root to the end. */
  path: string;
  width?: number | Vec;
  joints?: number;
  /** Where a curl is strongest, from 0 at the root to 1 at the end. */
  bend?: number;
  /** 1 spreads a curl over the whole length. Lower values gather it into an elbow at `bend`. */
  soft?: number;
  /** For an arm drawn over the body: where its outline begins at the neck and ends in the armpit. Both stay on the body, and between them the shoulder rounds as the arm turns. */
  shoulder?: [Vec, Vec];
}

export type SourcePaint =
  | string
  | { linear: { from: Vec; to: Vec }; stops: [number, string][] }
  | { radial: { center: Vec; radius: number }; stops: [number, string][] };

export interface SourceText {
  /** {number} is the part's own number, which motions and drives change. {name} is an input. */
  value: string;
  /** Where `align` says, and halfway up the capitals. */
  at: Vec;
  size: number;
  /** From 100 to 900. */
  weight?: number;
  /** A family that the app has loaded. Default: the device's own. */
  font?: string;
  align?: "left" | "center" | "right";
  width?: number;
  /** How many lines it may take before it shrinks. Default: 1. */
  lines?: number;
  /** Which line stays at `at` when there are more. "top": the first, so it grows down. "bottom": the last. Default: "middle", so it grows both ways. */
  valign?: "top" | "middle" | "bottom";
  /** A number above this shows as this and a plus: 99+. */
  max?: number;
  /** false: an input that goes to 0 goes on showing what it was, for a badge on its way out. */
  zero?: false;
  decimals?: number;
}

export interface SourcePart {
  id: string;
  parent?: string;
  /** The point it rotates and scales around. Default: the centre of its shape. */
  pivot?: Vec;
  /** The far end of a bone or of something that jiggles. */
  tip?: Vec;
  /** One line of words instead of a shape. */
  text?: SourceText;
  /** Nudges the part and its children without redrawing them. */
  offset?: Vec;
  /** Degrees it is turned at rest, clockwise around its pivot. It and its children are drawn as if it were upright. */
  rotate?: number;
  /** For a name that ends in "#": how many to make, numbered from 1, and how far each is from the one before. Parts whose parent repeats follow by themselves. */
  repeat?: { times: number; by?: Vec };
  shape?: Shape;
  evenOdd?: boolean;
  fill?: SourcePaint;
  stroke?: { color: string; width: number; cap?: "round" | "butt"; join?: "round" | "miter"; dash?: number[] };
  opacity?: number;
  /** Holds for its children too. */
  clip?: string;
  morphs?: Record<string, Shape>;
  /** On a head seen from the front: how round its face is, as [cx, cy, rx, ry]. Its "turnX" and "turnY", from -1 to 1, then turn it, and everything inside goes along by its depth. `skull` is the part whose outline ends the face, and `by` how far the middle of the face goes. */
  turn?: { ball: [number, number, number, number]; skull?: string; by?: Vec };
  /** In a head that turns: 1 lies on the face, more stands out from it, and below 0 is behind the head and goes the other way. Default: that of its parent. */
  depth?: number;
  /** In a head that turns: keeps its shape instead of going round with the face, as the rims of glasses do. */
  stiff?: boolean;
  /** The shape that this stroke is the edge of: this part itself, or another one with only a fill. Where the shape folds over itself it then covers its edge. A shape without a stroke that names itself only closes the holes that folds would leave. */
  edge?: string;
  /** Bends the shape along these parts instead of moving it rigidly. {"chest": 1, "armL": 0.3} also says how far it goes along with each at most, from 0 to 1. */
  bones?: string[] | Record<string, number>;
  /** A two-bone arm or leg from a point on the parent to a hand or foot part. With "bend": 0 it has no joint, for a leg too short for a knee: it stretches and shrinks instead. */
  limb?: { from: Vec; to: string; bend?: 1 | -1 | 0; slack?: number };
  hose?: Hose;
  /** A line for the part to travel along, which its "travel" property moves it over from 0 to 1. It starts at the pivot. {"along": "way"} takes the shape of another part. */
  route?: { path?: Shape; along?: string; turn?: boolean };
  /** "twin": a second part on the other side, named R where this one is named L. "join": the other half of this shape. */
  mirror?: "twin" | "join";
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
  /** Seconds between one numbered part, such as "dot1", and the next. Below 0, the last goes first. The beat lasts until all are done. */
  stagger?: number;
  /** Which look each group changes to when the beat starts. */
  look?: Record<string, string>;
  part?: string;
  amount?: number;
  height?: number;
  angle?: number;
  distance?: number;
  times?: number;
  /** For `start`: the motion that will walk. */
  before?: string;
  /** For `stop`: the motion that walked, and the foot that has just come down. */
  after?: string;
  foot?: string;
  /** A name sent to the app when the beat starts, to time a sound or a haptic by. */
  send?: string;
}

export interface SourceMotion {
  loop?: boolean;
  /** Plays it once more with left and right swapped. */
  alternate?: boolean;
  duration?: number;
  /** Which look each group has from the start. */
  look?: Record<string, string>;
  /** Seconds each named part trails behind, in every beat. */
  lag?: Record<string, number>;
  /** Each numbered part plays the whole motion this many seconds after the one before it. */
  stagger?: number;
  /** In moves meant for sharing: parts without which the motion makes no sense. */
  needs?: string[];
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
  /** 2 plays it twice as fast, -1 backwards, 0 not at all. States with the same motion and another speed carry on from where it is. */
  speed?: number;
  on?: Record<string, string>;
  when?: SourceCondition[];
}

/**
 * `above` and `below` together are a range. `rises` and `falls` hold at the moment the value changes.
 * With `at`, only when the motion gets to these times, or to where it puts down this foot. An `input` such
 * as "body.walk" is true while the layer `body` is in its state `walk`.
 */
export type SourceCondition = { input: string; at?: number | number[] | string; is?: number | boolean; above?: number; below?: number; rises?: true; falls?: true; to: string };

export interface SourceLayer {
  /** Both can be left to a borrowed layer with the same name. */
  start?: string;
  states?: Record<string, SourceState>;
  /** Triggers that work from any state. */
  on?: Record<string, string>;
  /** Conditions that work from any state. The first that holds decides, and if it leads to the current state, that stays. */
  when?: SourceCondition[];
}

export interface SourceDrive {
  /** "day#" gives each part that `move` names the input with its own number, or adds them all up in one. */
  input: string;
  /** "part.property", or a color such as "$paper" for every fill and stroke that has it. */
  move: string;
  from?: Vec;
  /** Instead of `from`: the one value that counts. "#" is the part's own number. */
  is?: number | boolean | "#";
  to: Vec | [string, string];
  smooth?: number;
  /** How much further the input has to be for each next numbered part. */
  stagger?: number;
}

/** A trigger to fire or a true/false input to flip, or the values to give to inputs: {"open": true}, where true fires a trigger. "#" is the part's own number. */
export type SourceTap = string | Record<string, number | boolean | "#">;

export type Path = (string | number)[];

export interface Problem {
  /** A hint is a question of taste: worth a look, but not a mistake. */
  level: "error" | "warning" | "hint";
  path: Path;
  message: string;
}
