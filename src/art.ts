import { createCanvas } from "@napi-rs/canvas";
import type { Doc } from "./doc.ts";
import { bounds, contains, flatten } from "./path.ts";
import type { Box } from "./path.ts";
import { draw } from "./canvas.ts";
import { Player } from "./player.ts";
import type { Source } from "./source.ts";

export type Kind = "biped" | "pet" | "side" | "quadruped";

/** From the side, the left one of a pair is the far one. Everything here works with L and R, and only the names in the drawing differ. */
export const toSides = (id: string) => id.replace(/^(near|far)(Arm|Hand|Leg|Foot)(?![a-z])/, (_, which, name) => `${name.toLowerCase()}${which === "far" ? "L" : "R"}`);
export const fromSides = (text: string) => text.replace(/\b(arm|hand|leg|foot|thigh)([LR])(?![a-z])/g, (_, name, side) => `${side === "L" ? "far" : "near"}${name[0].toUpperCase()}${name.slice(1)}`);
const renamed = <T extends { parts: { id: string }[] }>(all: T): T => ({ ...all, parts: all.parts.map((p) => ({ ...p, id: toSides(p.id) })) });

/** Names that drawing tools make up. */
const UNNAMED = /^(path|g|group|rect|rectangle|circle|ellipse|line(?!\d\d?$)|polygon|polyline|vector|layer|frame|union|subtract|intersect|exclude|clip-path-group|compound-path)[-_\d]*$/i;

/** What a character should be cut into, and what it can't do otherwise. */
const PIECES: { names: string[]; lost: string; only?: Kind }[] = [
  { names: ["head"], lost: "nodding and looking round" },
  { names: ["armL", "armR"], lost: "waving and cheering" },
  { names: ["handL", "handR"], lost: "hands that open", only: "biped" },
  { names: ["legL", "legR"], lost: "crouching", only: "biped" },
  { names: ["footL", "footR"], lost: "feet that stay put while the body moves" },
  { names: ["earL", "earR"], lost: "ears that turn", only: "pet" },
  { names: ["tail"], lost: "a swinging tail", only: "pet" },
];
/** The same for an animal on four legs. */
const ANIMAL: typeof PIECES = [
  { names: ["head"], lost: "nodding and looking up" },
  { names: ["foreNearLeg", "foreFarLeg", "hindNearLeg", "hindFarLeg"], lost: "walking" },
  { names: ["foreNearPaw", "foreFarPaw", "hindNearPaw", "hindFarPaw"], lost: "paws that stay on the ground" },
  { names: ["tail"], lost: "wagging" },
];

/** Which piece should reach under which, and the least they should share, in squares as wide as the piece is thick. */
const JOINTS: { piece: RegExp; to: (id: string) => string[]; depth: number }[] = [
  { piece: /^(arm|leg)[LR]$|^(fore|hind)(Near|Far)Leg$|^tail$/, to: () => ["torso", "body", "chest", "hips"], depth: 0.7 },
  { piece: /^hand[LR]$/, to: (id) => [`arm${id.at(-1)}`], depth: 0.3 },
  { piece: /^foot[LR]$/, to: (id) => [`leg${id.at(-1)}`], depth: 0.3 },
  { piece: /^(fore|hind)(Near|Far)Paw$/, to: (id) => [id.replace("Paw", "Leg")], depth: 0.3 },
  { piece: /^ear[LR]$/, to: () => ["head", "skull"], depth: 0.3 },
  { piece: /^head$/, to: () => ["neck", "torso", "body", "chest"], depth: 0.03 },
  { piece: /^neck$/, to: () => ["torso", "body", "chest"], depth: 0.1 },
];

const FACES = ["happy", "shocked", "sad"];

/** Looks for what will get in the way of moving a drawing. Nothing here is an error: it is what to ask of whoever draws it. */
export function checkArt(given: Doc, source: Source, kind?: Kind | "scene", viewBox?: number[]): string[] {
  const four = kind === "quadruped";
  const side = kind === "side";
  const doc = side ? renamed(given) : given;
  const out: string[] = [];
  const list = (ids: string[]) => (ids.length > 6 ? `${ids.slice(0, 6).join(", ")} and ${ids.length - 6} more` : ids.join(", "));
  const { parts, size: [width, height] } = doc;
  const drawn = parts.map((_, i) => i).filter((i) => parts[i].paths);
  const find = (id: string) => parts.findIndex((p) => p.id === id);
  const player = new Player(doc);

  const halves = new Set(source.parts.filter((p) => p.mirror === "join").map((p) => p.id));
  const [free, box] = roomAbove(player, drawn);
  // Small and thin things, such as glints and strands of hair, are fine together.
  const detail = 0.05 * Math.hypot(box.maxX - box.minX, box.maxY - box.minY);
  const joined = drawn.filter((i) => parts[i].fill && !halves.has(parts[i].id)).map((i) => ({ id: parts[i].id, count: pieces(player.outline(i), detail) })).filter(({ count }) => count > 1);
  if (joined.length)
    out.push(`Separate shapes drawn as one can only move together: ${list(joined.map(({ id, count }) => `${id} (${count} pieces)`))}. Split whichever should move on its own, such as two legs, or two eyes that wink`);

  const unnamed = drawn.map((i) => parts[i].id).filter((id) => UNNAMED.test(id));
  if (unnamed.length > 100) {
    out.push(`${unnamed.length} of ${drawn.length} shapes have no name, so this is a picture that was traced: things are cut up by color, and nothing is drawn behind anything. Don't name the pieces. Take it as the example for the look and draw it again, as "A picture that was traced" in the guide's art.md says`);
    return out;
  }
  if (unnamed.length) out.push(`${unnamed.length} of ${drawn.length} shapes have no real name: ${list(unnamed)}`);

  if (kind === "scene") {
    const spare = 0.05 * width;
    const short = parts.map((_, i) => i).filter((i) => parts[i].parent < 0).flatMap((i) => {
      const inside = drawn.filter((k) => k === i || within(doc, k, [parts[i].id]));
      if (!inside.length) return [];
      const box = bounds(inside.flatMap((k) => player.outline(k)));
      return box.minX <= 1 && box.maxX >= width - 1 && (box.minX > -spare || box.maxX < width + spare) ? [parts[i].id] : [];
    });
    if (short.length) out.push(`${list(short)} end${short.length > 1 ? "" : "s"} at the edge of the picture, so a gap opens there when it slides. Go on past both sides by about ${Math.round(width / 100) * 10}. Only a pattern that repeats, as wide as the picture or wider, stays as it is`);
    return out;
  }
  if (kind && free < 0.3) {
    const more = Math.ceil(((0.5 - free) * (box.maxY - box.minY)) / 10) * 10;
    const how = viewBox ? `Change the SVG's viewBox to "${viewBox[0]} ${viewBox[1] - more} ${viewBox[2]} ${viewBox[3] + more}"` : `Add ${more} to the height in "size" and give every part without a parent an "offset" of [0, ${more}]`;
    out.push(`There is little room for a jump: ${Math.round(free * 100)}% of the character's height is free above it, and half is good. ${how}`);
  }

  if (!kind) return out;
  if (drawn.length < 4) out.push(`The drawing is only ${drawn.length} shape${drawn.length > 1 ? "s" : ""}, so there is nothing to move separately`);
  const absent = (four ? ANIMAL : PIECES).filter(({ names, only }) => (!only || only === (side ? "biped" : kind)) && names.some((id) => find(id) < 0));
  if (absent.length)
    out.push(`No part is called ${absent.map(({ names, lost }) => `${names.filter((id) => find(id) < 0).join(" or ")} (needed for ${lost})`).join(", ")}. Name it if it is there, and cut it out if it is one shape with its neighbor`);
  if (four && (middle(player, find("head")) ?? Infinity) < (middle(player, find("torso")) ?? 0))
    out.push("It faces left. Draw it facing right, or its knees bend the wrong way. The app flips the picture for the way back");
  if (!side) for (const id of ["arm", "leg", "hand", "foot", "ear", "brow"]) {
    const [l, r] = [`${id}L`, `${id}R`].map((name) => middle(player, find(name)));
    if (l !== null && r !== null && l > r) out.push(`${id}L is on the right of the picture. L means the left as you look at it, so swap the names`);
  }

  const torso = drawn.filter((i) => within(doc, i, ["torso", "body"]) && !within(doc, i, ["head", "armL", "armR", "legL", "legR", "tail"]));
  const before = source.parts.filter((p) => /^arm[LR]$/.test(p.id) && !p.hose).flatMap(({ id }) => {
    const arm = drawn.filter((i) => within(doc, i, [id])).map((i) => ({ i, box: bounds(player.outline(i)) }));
    const [top, foot] = [Math.min(...arm.map(({ box }) => box.minY)), Math.max(...arm.map(({ box }) => box.maxY))];
    return arm.filter(({ i, box }) => parts[i].stroke && parts[i].paths!.some((c) => c.closed) && box.minY < top + (foot - top) * 0.1).map(({ i }) => i);
  }).filter((i) => torso.some((t) => t < i));
  if (kind === "biped" && before.length)
    out.push("The arms are drawn over the body with a line all round, which crosses the shoulder. Draw each as a fill without a line, and over it the same outline as an open stroke that goes from beside the neck down the outside and up the inside to the armpit");

  // Drawn small, a pixel is about 1/300 of the character.
  const scale = 300 / Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const isNamed = (i: number) => [...PIECES, ...ANIMAL].some(({ names }) => names.includes(parts[i].id));
  const mask = (root: number) => {
    const inside = drawn.filter((i) => {
      for (let k = i; k >= 0; k = parts[k].parent) {
        if (k === root) return true;
        if (isNamed(k)) return false;
      }
      return false;
    });
    return inside.length ? paint(doc, inside, width, height, scale) : null;
  };
  for (const { piece, to, depth } of JOINTS)
    for (const part of parts.filter((p) => piece.test(p.id))) {
      const [own, other] = [mask(find(part.id)), to(part.id).map((id) => find(id)).filter((i) => i >= 0).map(mask).find(Boolean)];
      if (!own || !other) continue;
      const area = own.reduce((sum, v) => sum + v, 0);
      const shared = own.reduce((sum, v, k) => sum + (v & other[k]), 0);
      const thick = area / longest(own, Math.ceil(width * scale));
      if (shared < depth * thick * thick) {
        const name = to(part.id).find((id) => find(id) >= 0)!;
        out.push(`${part.id} ${shared ? "hardly reaches" : "doesn't reach"} under or over ${name}, so a gap opens when it turns. Draw it on, with a round end, where ${name} hides it`);
      }
    }

  const faces = source.looks?.face ? Object.keys(source.looks.face) : parts.flatMap((p) => FACES.filter((f) => new RegExp(`(^|[-_])${f}$`, "i").test(p.id)));
  const missing = FACES.filter((f) => !faces.includes(f));
  if (missing.length && !side && !four) out.push(`No face for ${missing.join(", ")}. The character keeps the same expression through those reactions`);
  if ((side || four) && missing.includes("happy")) out.push("No face for happy. It keeps the same expression when it cheers");
  return side ? out.map(fromSides) : out;
}

function within(doc: Doc, i: number, ids: string[]): boolean {
  for (let k = i; k >= 0; k = doc.parts[k].parent) if (ids.includes(doc.parts[k].id)) return true;
  return false;
}

/** How many shapes an outline holds that lie apart. A hole belongs to the shape round it. */
function pieces(all: number[][], detail: number): number {
  const size = (b: Box) => Math.hypot(b.maxX - b.minX, b.maxY - b.minY);
  const outline = all.filter((c) => size(bounds([c])) >= detail);
  const boxes = outline.map((c) => bounds([c]));
  const apart = outline.filter((c, i) => !outline.some((o, k) => {
    if (k === i) return false;
    const [a, b] = [boxes[i], boxes[k]];
    const overlap = a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
    return overlap && (k < i || contains([flatten(o)], c[0], c[1]));
  }));
  return apart.length;
}

function roomAbove(player: Player, drawn: number[]): [number, Box] {
  const box = bounds(drawn.filter((i) => player.alpha[i] > 0.01).flatMap((i) => player.outline(i)));
  return [box.minY / (box.maxY - box.minY), box];
}

/** The x of the middle of a part and everything in it. */
function middle(player: Player, root: number): number | null {
  if (root < 0) return null;
  const { parts } = player.doc;
  const inside = parts.map((_, i) => i).filter((i) => {
    for (let k = i; k >= 0; k = parts[k].parent) if (k === root) return !!parts[i].paths;
    return false;
  });
  if (!inside.length) return null;
  const box = bounds(inside.flatMap((i) => player.outline(i)));
  return (box.minX + box.maxX) / 2;
}

/** Which pixels some parts cover, drawn without the rest. */
export function paint(doc: Doc, only: number[], width: number, height: number, scale: number): Uint8Array {
  const canvas = createCanvas(Math.ceil(width * scale), Math.ceil(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const parts = doc.parts.map((p, i) => (only.includes(i) ? { ...p, opacity: 1, clip: undefined } : { ...p, opacity: 1, fill: undefined, stroke: undefined }));
  draw(ctx as unknown as CanvasRenderingContext2D, new Player({ ...doc, parts }));
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return Uint8Array.from({ length: canvas.width * canvas.height }, (_, k) => (data[k * 4 + 3] > 127 ? 1 : 0));
}

/** The diagonal of what is covered, as a stand-in for its length. */
function longest(mask: Uint8Array, columns: number): number {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, 0, 0];
  mask.forEach((v, k) => {
    if (!v) return;
    const [x, y] = [k % columns, Math.floor(k / columns)];
    [minX, minY, maxX, maxY] = [Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y)];
  });
  return Math.hypot(maxX - minX, maxY - minY) || 1;
}
