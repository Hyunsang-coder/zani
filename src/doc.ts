/**
 * The compiled document that players read. `compile.ts` writes it and
 * `swift/Sources/Zani/Doc.swift` mirrors it, so change both together.
 */
export interface Doc {
  format: 1;
  name: string;
  size: [number, number];
  /** In draw order, back to front. */
  parts: Part[];
  /** Part indices with every parent before its children. */
  order: number[];
  limbs: Limb[];
  /** Animated properties. Tracks and drives refer to these by index. */
  slots: Slot[];
  motions: Motion[];
  inputs: Input[];
  layers: Layer[];
  drives: Drive[];
  /** [part index, input, value to set it to]. Without a value, a trigger is fired and a boolean flipped. */
  taps: [number, string, number?][];
}

export interface Part {
  id: string;
  parent: number;
  /** Rest position of the pivot, relative to the parent's pivot. */
  x: number;
  y: number;
  opacity: number;
  /** Degrees it is turned at rest. */
  rotate?: number;
  /** Relative to the pivot, or in canvas space when `skin` is set. */
  paths?: { closed: boolean; pts: number[] }[];
  /** Per morph, per contour: offsets added to `pts`. */
  morphs?: number[][][];
  skin?: { bones: number[]; weights: number[][] };
  /** In a head that turns. The first two morphs of the part `of` say how far, sideways and up or down, and `by` is how far the middle of the face goes then. The pivot takes its share of that, and each point of `paths` one on top of it. */
  turn?: { of: number; by: [number, number]; pivot: number; points?: number[][] };
  /** Index of the limb this part draws as a rounded line. Its outline comes from the joints, not from `paths`. */
  limb?: number;
  evenOdd?: boolean;
  fill?: Paint;
  /** `dash` takes turns: drawn, left out, drawn, ... along each contour. */
  stroke?: { color: string; width: number; cap: "round" | "butt"; join: "round" | "miter"; dash?: number[] };
  /** Colors the fill or stroke can move towards. Their weights follow the morph weights in the part's properties. */
  tints?: { of: "fill" | "stroke"; color: string }[];
  /** Parts whose shapes it only shows inside of: its own clip and those of the parts above it. */
  clip?: number[];
  /** Evenly spaced points on the way, and degrees turned by each, all from where the way starts. */
  route?: { closed: boolean; points: number[]; turns?: number[] };
  text?: Text;
  jiggle?: { stiffness: number; damping: number; amount: number; limit: number; length: number; angle: number };
}

/** Words in the device's own font, or in one that the app has loaded. */
export interface Text {
  /** Every second entry is a name whose value goes there: "number" for the part's own, or an input. */
  words: string[];
  /** Relative to the pivot. The middle of the capitals is at y. */
  at: [number, number];
  size: number;
  weight: number;
  font?: string;
  align: "left" | "center" | "right";
  /** Anything wider goes on to the next line while there is one, and then shrinks. */
  width?: number;
  lines?: number;
  /** The line that stays at `at`: the first or the last. Without it, the middle of them all does. */
  valign?: "top" | "bottom";
  /** A number above this shows as this and a plus. */
  max?: number;
  /** An input at 0 goes on showing what it was before. */
  zero?: false;
  decimals: number;
}

export interface Paint {
  color?: string;
  linear?: { from: [number, number]; to: [number, number] };
  radial?: { center: [number, number]; radius: number };
  stops?: { at: number; color: string }[];
}

/** Two bones bent so that the end of `lower` always reaches `target`. */
export interface Limb {
  upper: number;
  lower: number;
  target: number;
  lengths: [number, number];
  angles: [number, number];
  bend: 1 | -1 | 0;
}

export const X = 0;
export const Y = 1;
export const ROTATE = 2;
export const SCALE_X = 3;
export const SCALE_Y = 4;
export const OPACITY = 5;
/** Where along its length a stroke starts and ends being drawn, as distances from 0 and from 1. */
export const START = 6;
export const END = 7;
/** How far along its route a part is, as a share of the whole way. */
export const TRAVEL = 8;
/** What a text part counts to. */
export const NUMBER = 9;
/** How much of what drives set gets through to a part and everything below it, from none at 0 to all at 1. */
export const DRIVEN = 10;
/** Properties from here up are weights: first the part's morphs, then its tints. */
export const MORPH = 11;

export interface Slot {
  part: number;
  prop: number;
  /** Changes at once when the state changes, instead of blending. */
  snap?: boolean;
}

/** Scales and shares combine across layers by multiplying from 1. Everything else adds from 0. */
export const isFactor = (prop: number) => prop === SCALE_X || prop === SCALE_Y || prop === DRIVEN;

export interface Key {
  t: number;
  v: number;
  /** Easing into this key: absent = linear, [] = hold, 2 numbers = spring, 4 = cubic Bézier. */
  e?: number[];
}

export interface Motion {
  id: string;
  duration: number;
  loop: boolean;
  tracks: { slot: number; keys: Key[] }[];
  /** Names sent to the app when the motion reaches a time. */
  events?: { t: number; name: string }[];
  /** Plays in full even when the person has asked for reduced motion. */
  essential?: boolean;
}

export interface Input {
  id: string;
  type: "trigger" | "boolean" | "number" | "text";
  value: number;
  text?: string;
  /** Roughly the seconds it takes to get to a value the app sets, for a number that isn't there at once. */
  smooth?: number;
}

/** Holds when everything it asks for does. */
export interface Condition {
  input: string;
  is?: number;
  above?: number;
  below?: number;
  /** Only at the moment the value goes up, or down. */
  rises?: true;
  falls?: true;
  /** Only when the motion of the state gets to one of these times. */
  at?: number[];
  /** Instead of the value of the input: whether this layer is in this state. */
  state?: [layer: number, state: number];
  to: number;
}

export interface State {
  id: string;
  motion: number;
  then: number;
  fade: number;
  /** How fast it plays, if not at 1. Below 0 it runs backwards, and at 0 it stands still. */
  speed?: number;
  on: { input: string; to: number }[];
  when: Condition[];
}

export interface Layer {
  id: string;
  start: number;
  on: { input: string; to: number }[];
  states: State[];
}

export interface Drive {
  input: string;
  slot: number;
  /** The range of the input. Left out when `is` says which one value counts. */
  from?: [number, number];
  /** With this value of the input the property is at the second of `to`, and with any other at the first. */
  is?: number;
  to: [number, number];
  smooth: number;
}
