import type { Doc } from "../doc.ts";
import { JOINTS } from "../compile.ts";
import { measure, parsePath } from "../path.ts";
import type { Player } from "../player.ts";
import type { Path, Source, SourcePart } from "../source.ts";

type Vec = [number, number];

/** A point of the rig that a person can drag. */
export interface Joint {
  /** The part of the file it belongs to. */
  part: string;
  kind: "pivot" | "tip" | "from" | "hose" | "elbow";
  path: Path;
  /** For a hose: which point of its line this is, handles included, and that line. For an elbow: how many joints the hose has. */
  point: number;
  line: number[];
  /** Where it is written, and where that is on the canvas at rest. */
  own: Vec;
  at: Vec;
  /** The turn at rest of what it hangs on: the first four numbers of its matrix. */
  turn: number[];
}

export interface Edit {
  path: Path;
  value: unknown;
}

/** Points closer than this are the same joint, such as a wrist and the end of the arm. */
const SAME = 0.6;

const tenth = (v: number) => Math.round(v * 10) / 10;

/** The name in the file of what "armL:end" or "thighL:upper" is a joint of. */
export const owner = (id: string) => id.split(":")[0];

/** Only the drawing, with nothing that moves it. */
export const still = (doc: Doc): Doc => ({ ...doc, layers: [], drives: [] });

/** Every joint that the file places. A part that turns around its middle has none until it is the selected one. */
export function joints(source: Source, rest: Player, selected = ""): Joint[] {
  const { doc, world } = rest;
  const compiled = new Map(doc.parts.map((p, i) => [p.id, i]));
  const byId = new Map(source.parts.map((p) => [p.id, p]));
  const pivots: Vec[] = [];
  for (const i of doc.order) {
    const { x, y, parent } = doc.parts[i];
    const [px, py] = parent < 0 ? [0, 0] : pivots[parent];
    pivots[i] = [px + x, py + y];
  }
  /** How far the offsets of a part and everything above it have moved it. */
  const shift = (part: SourcePart): Vec => {
    const line = typeof part.shape === "object" && "along" in part.shape ? part.shape.along : undefined;
    const above = byId.get(owner(line ?? part.parent ?? ""));
    const [x, y] = above ? shift(above) : [0, 0];
    const [dx, dy] = line ? [0, 0] : part.offset ?? [0, 0];
    return [x + dx, y + dy];
  };

  return source.parts.flatMap((part, n): Joint[] => {
    const find = (id: string) => compiled.get(id.replace("#", "1")) ?? -1;
    const self = find(part.hose ? `${part.id}:1` : part.limb ? `${part.id}:upper` : part.id);
    const above = doc.parts[self].parent;
    const [sx, sy] = shift(part);
    const joint = (kind: Joint["kind"], path: Path, own: Vec, frame: number, point = 0, line: number[] = []): Joint => {
      const turn = frame < 0 ? [1, 0, 0, 1] : [...world.subarray(frame * 6, frame * 6 + 4)];
      const [px, py, tx, ty] = frame < 0 ? [0, 0, 0, 0] : [...pivots[frame], world[frame * 6 + 4], world[frame * 6 + 5]];
      const [x, y] = [own[0] + sx - px, own[1] + sy - py];
      return { part: part.id, kind, path: ["parts", n, ...path], point, line, own, turn, at: [turn[0] * x + turn[2] * y + tx, turn[1] * x + turn[3] * y + ty] };
    };
    const count = part.hose?.joints ?? JOINTS;
    const line = part.hose ? parsePath(part.hose.path)[0].pts : [];
    const drawn = part.shape && !(typeof part.shape === "object" && "along" in part.shape);
    const middle = part.id === selected && drawn && !(part.pivot || part.bones || part.hose || part.limb || part.route);
    return [
      ...(part.pivot && !part.hose ? [joint("pivot", ["pivot"], part.pivot, above)] : []),
      ...(middle ? [joint("pivot", ["pivot"], [pivots[self][0] - sx, pivots[self][1] - sy], above)] : []),
      ...(part.limb ? [joint("from", ["limb", "from"], part.limb.from, above)] : []),
      ...(part.tip ? [joint("tip", ["tip"], part.tip, self)] : []),
      ...Array.from({ length: line.length / 2 }, (_, k) => joint("hose", ["hose", "path"], [line[k * 2], line[k * 2 + 1]], self, k, line)),
      // The curl of a hose is strongest at `bend`, counted from the end of its first joint to the start of its last.
      ...(part.hose && count > 2 ? [joint("elbow", ["hose", "bend"], measure({ closed: false, pts: line })(1 / count + (part.hose.bend ?? 0.5) * (1 - 2 / count)), self, count, line)] : []),
    ];
  });
}

/** Handles steer the curve of a hose, and an elbow slides along it. Neither is a place where parts meet. */
export const steers = ({ kind, point }: Joint) => kind === "elbow" || (kind === "hose" && point % 3 > 0);

/** The joints that lie on this one, itself included. They move as one, so that the limb stays in one piece. */
export const together = (joint: Joint, all: Joint[]) =>
  steers(joint) ? [joint] : all.filter((j) => !steers(j) && Math.hypot(j.at[0] - joint.at[0], j.at[1] - joint.at[1]) < SAME);

/** How far along a line, from 0 to 1, its nearest point to a place is. */
function nearest(line: number[], x: number, y: number): number {
  const at = measure({ closed: false, pts: line });
  const far = (k: number) => Math.hypot(at(k / 200)[0] - x, at(k / 200)[1] - y);
  return Array.from({ length: 201 }, (_, k) => k).reduce((best, k) => (far(k) < far(best) ? k : best)) / 200;
}

/** The matrix part of a joint turned back: how far to go in the file for a way on the canvas. */
function back({ turn: [a, b, c, d] }: Joint, dx: number, dy: number): Vec {
  const det = a * d - b * c;
  return [(d * dx - c * dy) / det, (a * dy - b * dx) / det];
}

const written = (pts: number[]) => {
  const [x, y, ...rest] = pts.map(tenth);
  return `M${x} ${y}${Array.from({ length: rest.length / 6 }, (_, k) => `C${rest.slice(k * 6, k * 6 + 6).join(" ")}`).join("")}`;
};

/** Moves one end of a line and turns and stretches the rest of it along, so that it keeps its shape. */
function swung(line: number[], first: boolean, mx: number, my: number): number[] {
  const [ends, held] = [[line[0], line[1]], line.slice(-2)];
  const [[px, py], [qx, qy]] = first ? [held, ends] : [ends, held];
  const [ux, uy, vx, vy] = [qx - px, qy - py, qx + mx - px, qy + my - py];
  const long = ux * ux + uy * uy || 1;
  const [cos, sin] = [(ux * vx + uy * vy) / long, (ux * vy - uy * vx) / long];
  return line.map((_, k) => {
    const [x, y] = [line[k - (k % 2)] - px, line[k - (k % 2) + 1] - py];
    return k % 2 ? py + sin * x + cos * y : px + cos * x - sin * y;
  });
}

/** What to change in the file to move joints by this much on the canvas. */
export function moved(group: Joint[], dx: number, dy: number): Edit[] {
  const edits = new Map<string, Edit>();
  const lines = new Map<string, number[]>();
  for (const joint of group) {
    const { path, point, line, kind, own } = joint;
    const [mx, my] = back(joint, dx, dy);
    const key = path.join("/");
    if (kind === "elbow") {
      const t = nearest(line, own[0] + mx, own[1] + my);
      edits.set(key, { path, value: Math.round(Math.min(1, Math.max(0, (t - 1 / point) / (1 - 2 / point))) * 100) / 100 });
      continue;
    }
    if (kind !== "hose") {
      edits.set(key, { path, value: [tenth(own[0] + mx), tenth(own[1] + my)] });
      continue;
    }
    const last = line.length / 2 - 1;
    if (point === 0 || point === last) {
      lines.set(key, swung(lines.get(key) ?? line, point === 0, mx, my));
      edits.set(key, { path, value: written(lines.get(key)!) });
      continue;
    }
    const pts = lines.get(key) ?? [...line];
    lines.set(key, pts);
    // A point on the line takes its handles along, so that the curve keeps its shape there.
    for (const k of point % 3 ? [point] : [point - 1, point, point + 1]) {
      pts[k * 2] += mx;
      pts[k * 2 + 1] += my;
    }
    edits.set(key, { path, value: written(pts) });
  }
  return [...edits.values()];
}

/** Turns the knee or elbow of a limb the other way, with every line drawn along the same limb. */
export function flipped(source: Source, id: string): Edit[] {
  const { limb } = source.parts.find((p) => p.id === id)!;
  return source.parts.flatMap(({ limb: other }, i) =>
    other && other.to === limb!.to && Math.hypot(other.from[0] - limb!.from[0], other.from[1] - limb!.from[1]) < SAME
      ? [{ path: ["parts", i, "limb", "bend"], value: (other.bend ?? 1) * -1 }] : []);
}

const across = (id: string) => (/L$/.test(id) ? id.replace(/L$/, "R") : /R$/.test(id) ? id.replace(/R$/, "L") : undefined);

/** The joints of the part on the other side, by where they would be on this one. Someone seen from the side has none. */
function opposite(all: Joint[], id: string): { joint: Joint; to: Vec }[] {
  const root = all.find((j) => j.part === "root" && j.kind === "pivot");
  const other = across(id);
  if (!root || !other) return [];
  return all.filter((j) => j.part === id && j.kind !== "elbow").flatMap((joint) => {
    const match = all.find((j) => j.part === other && j.kind === joint.kind && j.point === joint.point && j.line.length === joint.line.length);
    return match ? [{ joint, to: [2 * root.at[0] - match.at[0], match.at[1]] as Vec }] : [];
  });
}

/** What to change to give a part the joints of the one on the other side. Empty if there is none like it. */
export function matched(source: Source, all: Joint[], id: string): Edit[] {
  const pairs = opposite(all, id);
  const line = pairs.filter(({ joint }) => joint.kind === "hose");
  const edits = pairs.flatMap(({ joint, to }) => moved(together(joint, all).filter((j) => j.part !== id || j.kind !== "hose"), to[0] - joint.at[0], to[1] - joint.at[1]));
  if (line.length) {
    edits.push({ path: line[0].joint.path, value: written(line.flatMap(({ joint, to }) => {
      const [mx, my] = back(joint, to[0] - joint.at[0], to[1] - joint.at[1]);
      return [joint.own[0] + mx, joint.own[1] + my];
    })) });
  }
  const [i, other] = [source.parts.findIndex((p) => p.id === id), source.parts.find((p) => p.id === across(id))];
  if (pairs.length && other?.hose?.bend !== undefined && source.parts[i].hose) edits.push({ path: ["parts", i, "hose", "bend"], value: other.hose.bend });
  return [...new Map(edits.map((e) => [e.path.join("/"), e])).values()];
}

/** Parts whose joints are far from where the other side, or the middle, says they belong. Right for a pose that isn't even, and a sign of a wrong guess otherwise. */
export function uneven(all: Joint[], height: number): string[] {
  const far = height * 0.05;
  const ids = [...new Set(all.map((j) => j.part))];
  const pairs = ids.filter((id) => across(id) && ids.includes(across(id)!));
  if (!pairs.length) return [];
  const root = all.find((j) => j.part === "root" && j.kind === "pivot");
  const middle = root ? all.filter((j) => j.kind === "pivot" && ["spin", "body", "hips", "chest", "head"].includes(j.part) && Math.abs(j.at[0] - root.at[0]) > far) : [];
  const sides = pairs.filter((id) => opposite(all, id).some(({ joint, to }) => !steers(joint) && Math.hypot(joint.at[0] - to[0], joint.at[1] - to[1]) > far));
  return [...middle.map((j) => j.part), ...sides];
}
