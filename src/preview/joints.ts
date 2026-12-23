import type { Doc } from "../doc.ts";
import { parsePath } from "../path.ts";
import type { Player } from "../player.ts";
import type { Path, Source, SourcePart } from "../source.ts";

type Vec = [number, number];

/** A point of the rig that a person can drag. */
export interface Joint {
  /** The part of the file it belongs to. */
  part: string;
  kind: "pivot" | "tip" | "from" | "hose";
  path: Path;
  /** For a hose: which point of its line this is, handles included, and that line. */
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
    const line = part.hose ? parsePath(part.hose.path)[0].pts : [];
    const drawn = part.shape && !(typeof part.shape === "object" && "along" in part.shape);
    const middle = part.id === selected && drawn && !(part.pivot || part.bones || part.hose || part.limb || part.route);
    return [
      ...(part.pivot && !part.hose ? [joint("pivot", ["pivot"], part.pivot, above)] : []),
      ...(middle ? [joint("pivot", ["pivot"], [pivots[self][0] - sx, pivots[self][1] - sy], above)] : []),
      ...(part.limb ? [joint("from", ["limb", "from"], part.limb.from, above)] : []),
      ...(part.tip ? [joint("tip", ["tip"], part.tip, self)] : []),
      ...Array.from({ length: line.length / 2 }, (_, k) => joint("hose", ["hose", "path"], [line[k * 2], line[k * 2 + 1]], self, k, line)),
    ];
  });
}

/** Handles steer the curve of a hose. The other points of its line are on it. */
export const steers = ({ kind, point }: Joint) => kind === "hose" && point % 3 > 0;

/** The joints that lie on this one, itself included. They move as one, so that the limb stays in one piece. */
export const together = (joint: Joint, all: Joint[]) =>
  steers(joint) ? [joint] : all.filter((j) => !steers(j) && Math.hypot(j.at[0] - joint.at[0], j.at[1] - joint.at[1]) < SAME);

/** What to change in the file to move joints by this much on the canvas. */
export function moved(group: Joint[], dx: number, dy: number): Edit[] {
  const edits = new Map<string, Edit>();
  const lines = new Map<string, number[]>();
  for (const { path, point, line, kind, own, turn: [a, b, c, d] } of group) {
    const det = a * d - b * c;
    const [mx, my] = [(d * dx - c * dy) / det, (a * dy - b * dx) / det];
    const key = path.join("/");
    if (kind !== "hose") {
      edits.set(key, { path, value: [tenth(own[0] + mx), tenth(own[1] + my)] });
      continue;
    }
    const pts = lines.get(key) ?? [...line];
    lines.set(key, pts);
    // A point on the line takes its handles along, so that the curve keeps its shape there.
    for (const k of point % 3 ? [point] : [point - 1, point, point + 1]) {
      if (k < 0 || k * 2 >= pts.length) continue;
      pts[k * 2] += mx;
      pts[k * 2 + 1] += my;
    }
    const [x, y, ...rest] = pts.map(tenth);
    const curves = Array.from({ length: rest.length / 6 }, (_, k) => `C${rest.slice(k * 6, k * 6 + 6).join(" ")}`);
    edits.set(key, { path, value: `M${x} ${y}${curves.join("")}` });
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
