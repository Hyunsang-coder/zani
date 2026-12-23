import { applyEdits, findNodeAtLocation, parseTree } from "jsonc-parser";
import { edit, inline } from "./file.ts";
import { bounds, parsePath } from "./path.ts";
import type { Path, Source, SourcePaint, SourcePart, Vec } from "./source.ts";

/**
 * Puts a new version of a drawing into a file that has been rigged. What a part looks like comes
 * from the drawing. Where it hangs and how it moves stays as it is in the file.
 */
export function redraw(text: string, source: Source, drawing: SourcePart[]): { text: string; notes: string[] } {
  const { colors = {} } = source;
  const old = new Map(source.parts.map((p) => [p.id, p]));
  // What repeats in the file was drawn once, and an SVG has no "#" in its names.
  const now = (id: string) => (!old.has(id) && old.has(`${id}#`) ? `${id}#` : id);
  drawing = drawing.map((p) => ({ ...p, id: now(p.id), ...(p.parent && { parent: now(p.parent) }) }));
  const place = new Map(source.parts.map((p, i) => [p.id, i]));
  const [changed, added, bent, notes]: string[][] = [[], [], [], []];
  const put = (path: Path, value: unknown) => {
    const spot = "\u0000";
    text = edit(text, path, value === undefined ? undefined : spot).replace(JSON.stringify(spot), () => inline(value));
  };
  const color = (value: string) => (value.startsWith("$") ? colors[value.slice(1)] : value)?.toLowerCase();
  const painted = (paint?: SourcePaint) => (typeof paint === "string" ? color(paint) : paint && inline({ ...paint, stops: paint.stops.map(([at, c]) => [at, color(c)]) }));

  for (const part of drawing) {
    const own = old.get(part.id);
    if (!own) continue;
    const at: Path = ["parts", place.get(part.id)!];
    const before = text;
    if (!part.shape) {
      // The middle of a group is where import put its pivot. Anywhere else is somebody's choice.
      const [was, is] = [middle(source.parts, part.id), part.pivot!];
      if (own.pivot && was && far(own.pivot, was) < 0.1 && far(is, was) >= 0.1) put([...at, "pivot"], is);
    } else if (own.limb || own.hose || own.text || typeof own.shape === "object") {
      bent.push(part.id);
      // A leg that was drawn as a filled shape can be a wide stroke here.
      const [fill, line] = own.fill || !part.fill ? [part.fill, part.stroke?.color] : [undefined, typeof part.fill === "string" ? part.fill : undefined];
      if (own.fill && fill && painted(own.fill) !== painted(fill)) put([...at, "fill"], fill);
      if (own.stroke && line && color(own.stroke.color) !== color(line)) put([...at, "stroke", "color"], line);
    }
    else {
      if (own.shape !== part.shape) put([...at, "shape"], part.shape);
      if (painted(own.fill) !== painted(part.fill)) put([...at, "fill"], part.fill);
      const line = (p: SourcePart) => p.stroke && inline({ ...p.stroke, color: color(p.stroke.color), cap: p.stroke.cap ?? "round", join: p.stroke.join ?? "round" });
      if (line(own) !== line(part)) put([...at, "stroke"], part.stroke);
      if (!!own.evenOdd !== !!part.evenOdd) put([...at, "evenOdd"], part.evenOdd);
    }
    if (text !== before) changed.push(part.id);
  }

  const ids = source.parts.map((p) => p.id);
  const known = (id: string) => old.has(id) || source.parts.some((p) => p.mirror === "twin" && `${p.id.slice(0, -1)}R` === id);
  // A group that the file does without, while it has what was in it, was taken apart on purpose.
  const byId = new Map(drawing.map((p) => [p.id, p]));
  const holds = (id: string): boolean => drawing.some((p) => p.parent === id && (p.shape ? known(p.id) : holds(p.id)));
  const apart = (p: SourcePart) => !p.shape && !known(p.id) && holds(p.id);
  drawing.forEach((part, n) => {
    if (known(part.id) || apart(part)) return;
    while (part.parent && apart(byId.get(part.parent)!)) part = { ...part, parent: byId.get(part.parent)!.parent };
    // Right after what it was drawn after, so that it covers the same things.
    const after = drawing.slice(0, n).map((p) => ids.indexOf(p.id)).reduce((a, b) => Math.max(a, b), -1);
    const node = findNodeAtLocation(parseTree(text, [], { allowTrailingComma: true })!, ["parts", Math.max(0, after)])!;
    const line = inline(part);
    text = applyEdits(text, [after < 0 ? { offset: node.offset, length: 0, content: `${line},\n    ` } : { offset: node.offset + node.length, length: 0, content: `,\n    ${line}` }]);
    ids.splice(after + 1, 0, part.id);
    added.push(part.id);
  });

  const drawn = new Set(drawing.map((p) => p.id));
  const missing = source.parts.filter((p) => typeof p.shape === "string" && !drawn.has(p.id)).map((p) => p.id);
  notes.push(changed.length ? `redrawn: ${changed.join(", ")}` : "no part looks different");
  if (added.length) notes.push(`new: ${added.join(", ")}. Give each what the pieces beside it have: a parent, a pivot, bones`);
  // Pieces that are out of order are those that aren't in the longest row that kept its order.
  const order = drawing.filter((p) => p.shape && old.has(p.id)).map((p) => p.id);
  const row = ascending(order.map((id) => place.get(id)!));
  const moved = order.filter((id) => !row.has(place.get(id)!));
  if (moved.length) notes.push(`drawn further back or front than in the file, which keeps its own order: ${moved.join(", ")}. Move their lines if you want the same`);
  if (bent.length) notes.push(`took no more than the new colors, because the file draws them its own way: ${bent.join(", ")}`);
  if (missing.length) notes.push(`not in the drawing: ${missing.join(", ")}. Delete those that are gone, and give those that only changed their name the old one in the SVG`);
  return { text, notes };
}

/** The most numbers of a list that can be kept, in the order they are in, so that they only go up. */
function ascending(list: number[]): Set<number> {
  const rows: number[][] = [];
  for (const [i, v] of list.entries()) rows.push([...list.slice(0, i).reduce<number[]>((best, w, k) => (w < v && rows[k].length > best.length ? rows[k] : best), []), v]);
  return new Set(rows.reduce((a, b) => (b.length > a.length ? b : a), []));
}

const far = ([ax, ay]: Vec, [bx, by]: Vec) => Math.hypot(ax - bx, ay - by);

/** The middle of everything drawn in a group. */
function middle(parts: SourcePart[], group: string): Vec | undefined {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const inside = (p?: SourcePart): boolean => !!p && (p.parent === group || inside(byId.get(p.parent!)));
  const points = parts.filter((p) => typeof p.shape === "string" && inside(p)).flatMap((p) => parsePath(p.shape as string).map((c) => c.pts));
  if (!points.length) return undefined;
  const box = bounds(points);
  return [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
}
