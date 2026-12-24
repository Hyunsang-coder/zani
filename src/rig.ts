import { fromSides, paint, toSides } from "./art.ts";
import type { Kind } from "./art.ts";
import { reach } from "./checks.ts";
import type { Doc } from "./doc.ts";
import { inline, load } from "./file.ts";
import { measure, parsePath, shut } from "./path.ts";
import { Player } from "./player.ts";
import type { Beat, Source, SourceMotion, SourcePart, Vec } from "./source.ts";

/** What moves on its own, by the names a drawing gives it. */
const PIECE = /^(shadow|torso|neck|head|tail|(arm|hand|leg|foot|ear)[LR]|(fore|hind)(Near|Far)(Leg|Paw))$/;
/** Names that belong to the parts added here. */
const TAKEN = ["root", "spin", "hips", "chest", "thighL", "thighR"];
/** The legs of an animal from the side. */
const LEGS = ["hindFar", "foreFar", "hindNear", "foreNear"];
const EAR = /^(ear(Near|Far)?|(near|far)Ear)$/;
const FACES = ["calm", "happy", "laugh", "shocked", "scared", "sad", "content", "curious", "thinking", "sleepy", "yawning", "asleep"];
/** What stands in for a face that wasn't drawn. */
const LIKE = { laugh: "happy", scared: "shocked", content: "happy" };
const FEATURE = /eye|iris|pupil|glint|lid|brow|nose|muzzle|snout|beak|mouth|smile|cheek|blush|whisker|freckle|face|glasses|lens|goggles/i;
const GLASSES = /glasses|lens|goggles/i;
const NOSE = /nose|muzzle|snout|beak/i;
const HAIR = /hair|fringe|bangs|cap|hat|hood/i;
/** How far things stand out from the middle of the head, which the face does by 1. */
const [EARS, BEHIND] = [-0.18, -0.2];
/** How far the top of an arm or a leg stays with the body it comes out of, how far a coat or a skirt goes along with a thigh, and the end of a leg with the foot. */
const [GIVE, TUG, ANKLE] = [0.5, 0.3, 0.8];

interface Area {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface Scene {
  /** What the group of the character was in. */
  parent?: string;
  behind: SourcePart[];
  before: SourcePart[];
}

/** Takes a character out of the scene that was drawn around it. */
export function takeOut(source: Source, id: string): { character: Source; scene: Scene } {
  const byId = new Map(source.parts.map((p) => [p.id, p]));
  const group = byId.get(id);
  if (!group || group.shape) throw new Error(group ? `"${id}" is a shape. Put the whole character in a group and name that` : `the drawing has no group called "${id}". It has ${source.parts.filter((p) => !p.shape && !p.parent).map((p) => p.id).join(", ")}`);
  const inside = (p?: SourcePart): boolean => !!p && (p.parent === id || inside(byId.get(p.parent!)));
  const [first, scene] = [source.parts.findIndex(inside), source.parts.filter((p) => !inside(p) && p !== group)];
  const parts = source.parts.filter(inside).map((p) => (p.parent === id ? { ...p, parent: undefined } : p));
  return {
    character: { ...source, parts },
    scene: { parent: group.parent, behind: scene.filter((p) => source.parts.indexOf(p) < first), before: scene.filter((p) => source.parts.indexOf(p) > first) },
  };
}

/** Turns an imported drawing whose pieces have the usual names into a character that can borrow moves. */
export function rigArt(source: Source, doc: Doc, kind: Kind, scene?: Scene, style?: string): { source: string; notes: string[] } {
  const four = kind === "quadruped";
  const side = kind === "side" || four;
  if (side) source = { ...source, parts: source.parts.map((p) => ({ ...p, id: toSides(p.id), ...(p.parent && { parent: toSides(p.parent) }) })) };
  const named = (text: string) => (side ? fromSides(text) : text);
  if (source.parts.some((p) => p.hose || p.limb || p.bones || p.mirror || p.id === "root")) throw new Error("this file has been rigged already");
  const kept = (["motions", "inputs", "layers", "looks", "drives", "taps", "use", "rig"] as const).filter((key) => Object.keys(source[key] ?? {}).length);
  if (kept.length) throw new Error(`this file already has ${kept.join(", ")}, which rigging would overwrite. Rig the drawing first and add them after`);
  const notes: string[] = [];
  const parts = untangle(source.parts);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const drawn = new Map(parts.map((p) => [p.id, doc.parts.findIndex((d) => (side ? toSides(d.id) : d.id) === p.from)]));
  const [width, height] = source.size;
  const scale = 400 / Math.max(width, height);
  const columns = Math.ceil(width * scale);
  const round = (v: number) => Math.round(v * 10) / 10 + 0;
  const at = (x: number, y: number): Vec => [round(x), round(y)];

  const masks = new Map<string, Uint8Array>();
  const maskOf = (key: string, ids: string[]) => {
    if (!masks.has(key)) masks.set(key, paint(doc, ids.map((id) => drawn.get(id)!), width, height, scale));
    return masks.get(key)!;
  };
  const pieceOf = (part?: SourcePart): string | undefined => (!part ? undefined : PIECE.test(part.id) ? part.id : pieceOf(byId.get(part.parent!)));
  const shapes = (piece: string) => parts.filter((p) => p.shape && pieceOf(p) === piece).map((p) => p.id);
  const area = (mask: Uint8Array): Area => {
    const a = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    mask.forEach((v, k) => {
      if (!v) return;
      const [x, y] = [(k % columns) / scale, Math.floor(k / columns) / scale];
      Object.assign(a, { minX: Math.min(a.minX, x), minY: Math.min(a.minY, y), maxX: Math.max(a.maxX, x + 1 / scale), maxY: Math.max(a.maxY, y + 1 / scale) });
    });
    return a;
  };
  const box = (id: string) => area(maskOf(`only ${id}`, inside(id)));
  const inside = (id: string) => parts.filter((p) => p.shape && within(p, id)).map((p) => p.id);
  const within = (part: SourcePart | undefined, id: string): boolean => !!part && (part.id === id || within(byId.get(part.parent!), id));

  const lacking = ["torso", "head", ...(four ? LEGS.flatMap((leg) => [`${leg}Leg`, `${leg}Paw`]) : [])].filter((name) => !shapes(name).length);
  if (lacking.length) throw new Error(`the drawing has no part called ${lacking.join(lacking.length > 2 ? ", " : " or ")}. Name the pieces first: \`zani art\` lists them`);

  const swings: string[] = [];
  // What has no usual name goes with the piece it covers most.
  const pieces = [...new Set(parts.map(pieceOf))].filter((p): p is string => !!p && p !== "shadow" && shapes(p).length > 0);
  for (const part of parts.filter((p) => !p.parent && !pieceOf(p))) {
    if (/hair/i.test(part.id)) {
      part.parent = "head";
      continue;
    }
    const own = maskOf(`only ${part.id}`, inside(part.id));
    // A bag at the hip lies on the coat, though there is more of the leg behind it.
    const onTop = own.map((v, k) => (v ? pieces.findLastIndex((piece) => maskOf(piece, shapes(piece))[k]) + 1 : 0));
    const shared = (piece: string) => onTop.reduce((sum, v) => sum + Number(v === pieces.indexOf(piece) + 1), 0);
    const home = pieces.reduce((best, piece) => (shared(piece) > shared(best) ? piece : best), "torso");
    // What a character carries keeps its shape. What it wears bends with it.
    const carried = home === "torso" && !part.shape && shared(home) < own.reduce((n, v) => n + v, 0) / 2;
    part.parent = carried ? "chest" : home;
    const hangs = carried && parts.indexOf(part) > parts.findIndex((p) => pieceOf(p) === "torso");
    if (hangs) swings.push(part.id);
    notes.push(`"${part.id}" has no usual name. It moves with ${home}, which it covers most${carried ? `, as something it carries${hangs ? ', and swings from its top. Put its "pivot" at the strap if that is somewhere else' : ""}` : ""}`);
  }

  const skull = skullOf();
  const mask = (piece: string) => maskOf(piece, shapes(piece));
  const has = (piece: string) => pieces.includes(piece);
  const behind = parts.slice(0, parts.findIndex((p) => p.id === skull)).filter((p) => p.parent === "head" && !PIECE.test(p.id));
  // Long hair is behind the head and behind the body, so it can't be drawn along with the rest of the head.
  const body = () => parts.findIndex((p) => /^(torso|neck|arm|hand|leg|foot)/.test(pieceOf(p) ?? ""));
  const chin = box(skull).maxY;
  for (const { id } of side ? [] : behind) {
    const own = maskOf(`only ${id}`, inside(id));
    if (area(own).maxY > chin) swings.push(id);
    if (area(own).maxY <= chin || parts.findIndex((p) => p.id === id) < body() || !["torso", "neck"].some((piece) => has(piece) && mask(piece).some((v, k) => v & own[k]))) continue;
    const all = parts.filter((p) => within(p, id));
    for (const p of all) parts.splice(parts.indexOf(p), 1);
    parts.splice(body(), 0, ...all);
    notes.push(`"${id}" hangs down behind the body, so it is drawn before it. It still moves with the head`);
  }
  const torso = area(mask("torso"));
  // A tail or a bag can pull one of these to the side, but not most of them.
  const pair = (name: string) => (has(`${name}L`) && has(`${name}R`) ? [area(mask(`${name}L`)).minX + area(mask(`${name}R`)).maxX] : []);
  const centers = [torso.minX + torso.maxX, area(maskOf("skull", inside(skull))).minX + area(maskOf("skull", inside(skull))).maxX, ...["arm", "leg", "foot"].flatMap(pair)];
  const lineOf = (piece: string, near: Vec) => {
    const [only, ...more] = shapes(piece).map((id) => byId.get(id)!);
    return (!more.length && !only.fill && pen(only, near)) || spine(mask(piece), columns, scale, near);
  };
  if (four && box("head").minX + box("head").maxX < torso.minX + torso.maxX) throw new Error("it faces left, so its knees would bend the wrong way. Draw it facing right");
  const animal = four ? skeleton() : undefined;
  const middle = animal?.back[0] ?? centers.sort((a, b) => a - b)[Math.floor(centers.length / 2)] / 2;
  const everything = pieces.map((p) => area(mask(p)));
  const [top, ground] = [Math.min(...everything.map((a) => a.minY)), Math.max(...everything.map((a) => a.maxY))];
  const head = area(maskOf("chin", inside("head").filter((id) => ![...behind.map((p) => p.id), "neck"].some((other) => within(byId.get(id), other)))));
  const neck = head.maxY > torso.minY ? torso.minY + (head.maxY - torso.minY) * 0.25 : (head.maxY + torso.minY) / 2;
  const waist = torso.minY + (torso.maxY - torso.minY) * (kind === "pet" ? 0.67 : 0.6);
  const center: Vec = [middle, (torso.minY + torso.maxY) / 2];

  const handles: SourcePart[] = [
    { id: "root", pivot: at(middle, ground) },
    { id: "spin", parent: "root", pivot: at(...center) },
    { id: "body", parent: "spin", pivot: at(middle, ground - (ground - neck) * (kind === "pet" ? 0.04 : 0.17)) },
    { id: "hips", parent: "body", pivot: at(middle, animal?.back[1] ?? waist), tip: animal ? at(...animal.legs.hindNear.hip) : at(middle, torso.maxY) },
    { id: "chest", parent: "body", pivot: at(middle, animal?.back[1] ?? waist), tip: animal ? at(...animal.neck) : at(middle, torso.minY) },
  ];
  const own = new Map<string, Partial<SourcePart>>();
  /** Groups whose shapes bend, so that the group itself has nothing left to do. */
  const flat = new Map<string, Partial<SourcePart>>();
  const lines: SourcePart[] = [];

  for (const id of ["armL", "armR", "tail"].filter(has)) {
    const long = lineOf(id, id === "tail" ? center : [middle, torso.minY]);
    const parent = id === "tail" ? "hips" : "chest";
    if (long.length < long.thick * 1.6) {
      own.set(id, { parent, pivot: at(...long.points[0]), tip: at(...long.points.at(-1)!), jiggle: id === "tail" || undefined });
      notes.push(`"${id}" is too short to bend, so it turns stiffly`);
      continue;
    }
    // An arm turns in the middle of its round shoulder. A tail that did would push the end it hides under the body into view.
    const line = trim(long.points, id === "tail" ? 0 : long.thick / 2, long.thick * 0.2);
    // One that lies over the body stays on it at both ends of its outline, and turns close to the upper one, so that the shoulder goes up with it.
    const over = !side && parts.findIndex((p) => pieceOf(p) === id) > parts.findIndex((p) => pieceOf(p) === "torso");
    const ends = over && endsOf(id);
    if (ends) {
      const [[x, y], [ax, ay]] = ends;
      const out = Math.sign((ax - x) * (line.at(-1)![1] - y) - (ay - y) * (line.at(-1)![0] - x)) * 0.04;
      line.splice(0, 1, [x + (ax - x) * 0.05 - (ay - y) * out, y + (ay - y) * 0.05 + (ax - x) * out]);
    }
    own.set(id, {
      parent, hose: { path: curve(line, round), joints: 8, ...(/^arm/.test(id) && (kind === "pet" ? { soft: 1 } : style === "natural" && !parts.some((p) => pieceOf(p) === id && p.stroke) && { soft: 0.1 })), ...(ends && { shoulder: ends.map(([x, y]) => at(x, y)) as [Vec, Vec] }) },
      ...(id === "tail" && { jiggle: { stiffness: 110, damping: 7, amount: 0.12, limit: 10 } }),
    });
    flat.set(id, { parent, bones: id === "tail" ? [id] : over ? [id, `${id}:end`] : { chest: GIVE, [id]: 1, [`${id}:end`]: 1 } });
    const hand = `hand${id.at(-1)}`;
    if (has(hand)) own.set(hand, { parent: id, pivot: at(...line.at(-1)!) });
  }

  for (const [name, { hip, hock, ankle, stub }] of Object.entries(animal?.legs ?? {})) {
    const [leg, paw, bones, heel] = ["Leg", "Paw", "Bones", "Heel"].map((part) => `${name}${part}`);
    const on = name.startsWith("hind") ? "hips" : "chest";
    // A knee in a leg this short would only make a fold.
    handles.push({ id: bones, parent: on, limb: { from: at(...hip), to: hock ? `${name}Hock` : paw, ...(stub ? { bend: 0 } : { bend: 1, slack: hock ? 0.05 : 0.015 }) } });
    // A hind leg has a knee that points forwards and a heel that points back, high above the paw.
    if (hock) handles.push({ id: heel, parent: paw, pivot: at(...ankle), tip: at(...hock) }, { id: `${name}Hock`, parent: heel, pivot: at(...hock) });
    own.set(paw, { parent: "spin", pivot: at(...ankle) });
    flat.set(leg, { parent: on, bones: stub ? [on, `${bones}:upper`, `${bones}:lower`] : { [on]: GIVE, [`${bones}:upper`]: 1, [`${bones}:lower`]: 1, ...(hock && { [heel]: 1 }) } });
  }

  const thighs = new Map<string, string>();
  const skirted = (leg: string) => {
    const { points } = lineOf(leg, center);
    const [x, y] = points[Math.floor(points.length / 2)];
    return mask("torso")[Math.floor(y * scale) * columns + Math.floor(x * scale)];
  };
  // An even tube can be drawn as a limb, which has a knee. Anything else keeps its shape and is squeezed.
  // So is a leg in a skirt, because a knee would stick out beside it.
  const tube = (leg: string) => {
    const long = lineOf(leg, center);
    const [only, ...more] = shapes(leg).map((id) => byId.get(id)!);
    return only && !more.length && !skirted(leg) && (typeof only.fill === "string" || !only.fill) && long.even && long.length > long.thick * 1.3;
  };
  // One leg with a knee beside one without would stand crooked, however little they differ.
  const tubes = ["legL", "legR"].filter(has).every(tube);
  for (const which of ["L", "R"]) {
    const [leg, foot, thigh] = [`leg${which}`, `foot${which}`, `thigh${which}`];
    if (!has(leg)) {
      if (!has(foot)) continue;
      const a = area(mask(foot));
      own.set(foot, { parent: "spin", pivot: at((a.minX + a.maxX) / 2, a.maxY - (a.maxY - a.minY) * 0.6) });
      continue;
    }
    const long = lineOf(leg, center);
    const [hip, end] = [trim(long.points, long.thick / 2, 0)[0], long.points.at(-1)!];
    const sole = has(foot) ? area(mask(foot)).maxY : area(mask(leg)).maxY;
    // The middle line of a wide trouser leg runs out into a corner of its hem, beside the foot.
    const shoe = has(foot) ? area(mask(foot)) : undefined;
    const joint = shoe && (end[0] < shoe.minX || end[0] > shoe.maxX) ? meeting(mask(leg), mask(foot)) : undefined;
    const ankle = joint ? at(...joint) : at(end[0], Math.min(end[1], sole) - long.thick / 2);
    const only = shapes(leg).length === 1 ? byId.get(shapes(leg)[0])! : undefined;
    const line = only?.fill ? only.stroke : undefined;
    // From the side both knees bend the same way, and a bow in a standing leg shows.
    const bend = side || which === "R" ? 1 : -1;
    const slack = side ? 0.006 : 0.02;
    thighs.set(leg, `${thigh}:upper`);
    if (has(foot) && side && !(only && long.even && (!only.fill || typeof only.fill === "string"))) {
      // Whatever a leg looks like, it needs a knee to walk with.
      handles.push({ id: thigh, parent: "hips", limb: { from: at(...hip), to: foot, bend, slack } });
      own.set(foot, { parent: "spin", pivot: ankle });
      flat.set(leg, { parent: "hips", bones: { hips: GIVE, [`${thigh}:upper`]: 1, [`${thigh}:lower`]: 1 } });
      continue;
    }
    if (has(foot) && only && (side ? tube(leg) : tubes)) {
      const limb = { from: at(...hip), to: foot, bend, slack } as const;
      const wide = round(long.thick);
      if (line) lines.push({ id: `${leg}Line`, parent: "hips", limb, stroke: { color: line.color, width: wide } });
      lines.push({ id: leg, parent: "hips", limb, stroke: { color: (only.fill as string) ?? only.stroke!.color, width: round(wide - (line ? line.width * 2 : 0)) } });
      own.set(foot, { parent: "spin", pivot: ankle });
      flat.set(leg, {});
      thighs.set(leg, `${leg}:upper`);
      continue;
    }
    const step = { parent: "spin", pivot: ankle, tip: at(ankle[0], sole) };
    // In a deep crouch nothing would be left of a shorter one, and the skirt over it would tip.
    if (skirted(leg) && ankle[1] - hip[1] < (ground - neck) * 0.3) notes.push(`"${leg}" starts only ${Math.round(ankle[1] - hip[1])} above the ankle, so the hem tilts in a crouch. Draw it up to the hip under the skirt, ${Math.round((ground - neck) * 0.3)} or more`);
    if (has(foot)) {
      handles.push({ id: thigh, parent: "hips", limb: { from: at(...hip), to: foot, bend: 0 } });
      own.set(foot, step);
      flat.set(leg, { parent: "hips", bones: { [`${thigh}:upper`]: 1, [`${thigh}:lower`]: 1, [foot]: ANKLE } });
      continue;
    }
    thighs.set(leg, thigh);
    handles.push({ id: thigh, parent: "hips", pivot: at(...hip), tip: at(hip[0] + (ankle[0] - hip[0]) * 0.4, hip[1] + (ankle[1] - hip[1]) * 0.4) });
    handles.push({ id: foot, ...step });
    flat.set(leg, { parent: "spin", bones: [thigh, foot] });
  }
  // From the side one leg swings forwards as the other goes back, so a coat goes with the near one.
  const front = parts.map(pieceOf).findLast((piece) => thighs.has(piece!));
  const tugs = [...thighs].filter(([leg]) => !side || leg === front).map(([, thigh]) => [thigh, TUG]);
  flat.set("torso", { parent: "body", bones: tugs.length ? { hips: 1, chest: 1, ...Object.fromEntries(tugs) } : ["hips", "chest"] });

  const face = area(maskOf("skull", inside(skull)));
  const faces = FACES.filter((name) => byId.has(name) && inside(name).length);
  const groups = new Map<string, SourcePart>();
  const group = (id: string, y: number) => {
    if (!byId.has(id)) groups.set(id, { id, parent: "head", pivot: at((face.minX + face.maxX) / 2, y) });
    return id;
  };
  const tall = face.maxY - face.minY;
  const rest = faces.includes("calm") ? box("calm") : undefined;
  group("face", rest ? (rest.minY + rest.maxY) / 2 : face.minY + tall * 0.58);
  own.set("head", { parent: "chest", pivot: animal ? at(...animal.neck) : at(middle, neck), ...(!side && { turn: glance(ball()) }) });
  for (const id of ["face", "front", "fringe"]) if (byId.has(id)) own.set(id, { parent: "head" });
  for (const [id, depth] of [["ears", EARS], ["hairBack", BEHIND]] as const) if (byId.has(id)) own.set(id, { parent: "head", ...(!side && { depth }) });
  if (has("neck")) {
    own.set("neck", { parent: "chest" });
    if (animal) {
      own.set("head", { ...own.get("head"), tip: at((face.minX + face.maxX) / 2, (face.minY + face.maxY) / 2) });
      flat.set("neck", { parent: "chest", bones: ["chest", "head"] });
    }
  }
  let past = false;
  for (const part of parts.filter((p) => p.parent === "head" && !own.has(p.id))) {
    if (part.id === skull) {
      past = true;
      continue;
    }
    if (/^ear[LR]$/.test(part.id)) {
      const [root, tip] = ends(mask(part.id), maskOf("skull", inside(skull)), columns, scale, [middle, (face.minY + face.maxY) / 2]);
      own.set(part.id, { parent: kind === "pet" ? "head" : group("ears", face.minY + tall * 0.4), ...(!side && { depth: EARS }), pivot: at(...root), tip: at(...tip), jiggle: { stiffness: 240, damping: 11, amount: 0.35, limit: 16 } });
      continue;
    }
    if (four && EAR.test(part.id)) {
      // One that hangs does so from its end at the crown. One that stands has its other end in the head.
      const { points } = spine(maskOf(`only ${part.id}`, inside(part.id)), columns, scale, [(face.minX + face.maxX) / 2, face.minY]);
      const on = ([x, y]: Vec) => maskOf("skull", inside(skull))[Math.floor(y * scale) * columns + Math.floor(x * scale)];
      if (!on(points[1]) && on(points.at(-2)!)) points.reverse();
      const stands = points.at(-1)![1] < points[1][1];
      own.set(part.id, { parent: "head", pivot: at(...points[1]), tip: at(...points.at(-1)!), jiggle: stands ? { stiffness: 240, damping: 11, amount: 0.15, limit: 8 } : { stiffness: 160, damping: 9, amount: 0.4, limit: 22 } });
      continue;
    }
    const a = box(part.id);
    const y = (a.minY + a.maxY) / 2;
    const small = (a.maxX - a.minX) * (a.maxY - a.minY) < 0.3 * (face.maxX - face.minX) * tall;
    const [low, contained] = [y > face.minY + tall * 0.4, a.minX >= face.minX && a.maxX <= face.maxX && a.maxY <= face.maxY];
    if (faces.includes(part.id) || ["lids", "talk"].includes(part.id) || (FEATURE.test(part.id) && past)) own.set(part.id, { parent: "face" });
    else if (HAIR.test(part.id)) own.set(part.id, { parent: past ? group("front", face.minY + tall * 0.2) : group("hairBack", face.minY + tall * 0.4) });
    else if (past && small && low && contained) own.set(part.id, { parent: "face" });
    else if (past && !low && a.minY < face.minY + tall * 0.12) own.set(part.id, { parent: group("front", face.minY + tall * 0.2) });
    if (!side && !past) own.set(part.id, { ...own.get(part.id), depth: BEHIND });
    else if (!side && NOSE.test(part.id)) own.set(part.id, { ...own.get(part.id), depth: 1.3 });
    else if (!side && GLASSES.test(part.id)) own.set(part.id, { ...own.get(part.id), stiff: true });
  }

  for (const id of swings) {
    const a = box(id);
    const x = (a.minX + a.maxX) / 2;
    const hair = byId.get(id)!.parent === "head";
    own.set(id, {
      ...own.get(id), parent: own.get(id)?.parent ?? byId.get(id)!.parent, pivot: at(x, hair ? (face.minY + face.maxY) / 2 : a.minY), tip: at(x, a.maxY),
      jiggle: hair ? { stiffness: 130, damping: 9, amount: 0.15, limit: 6 } : { stiffness: 120, damping: 7, amount: 0.4, limit: 18 },
    });
  }

  // A blink closes the eyes of the resting face, so the lids belong to it.
  const awake = faces.includes("calm") ? "calm" : "face";
  if (byId.has("lids")) own.set("lids", { parent: awake });
  if (byId.has("talk")) own.set("talk", { parent: awake });
  const eyes = findEyes();
  if (eyes.length) {
    const main = eyes.map(box).reduce((best, a) => (a.maxY - a.minY > best.maxY - best.minY ? a : best));
    for (const id of eyes) own.set(id, { ...own.get(id), pivot: at((box(id).minX + box(id).maxX) / 2, (main.minY + main.maxY) / 2) });
  } else notes.push(`No eyes found, so it doesn't blink. Name them in "rig": {"eyes": [...]}`);

  const looks: NonNullable<Source["looks"]> = {};
  if (faces.includes("calm") && faces.length > 1) {
    // The borrowed yawn opens a mouth called yawn, so the face round it has another name.
    looks.face = Object.fromEntries(faces.map((name) => [name === "yawning" ? "yawn" : name, [name]]));
    for (const [name, like] of Object.entries(LIKE)) if (!faces.includes(name) && faces.includes(like) && (name !== "content" || kind === "pet")) looks.face[name] = [like];
  } else if (faces.length) notes.push(`There is no group called calm, so ${faces.join(", ")} would be drawn over the resting face. Put its eyes, brows and mouth in a group called calm`);
  if (byId.has("lids")) looks.lids = { open: eyes, shut: ["lids"] };
  if (["L", "R"].some((s) => byId.has(`fist${s}`) && byId.has(`palm${s}`))) looks["hand*"] = { rest: ["fist*"], open: ["palm*"] };
  if (byId.has("talk")) {
    const spoken = box("talk");
    const mouths = parts.filter((p) => p.shape && within(p, awake) && !within(p, "talk") && !within(p, "lids") && !eyes.includes(p.id)).filter((p) => {
      const a = box(p.id);
      return Math.min(a.maxX, spoken.maxX) > Math.max(a.minX, spoken.minX) && Math.abs(a.minY + a.maxY - spoken.minY - spoken.maxY) < Math.max(a.maxY - a.minY, spoken.maxY - spoken.minY) * 1.2;
    });
    looks.mouth = { rest: mouths.map((p) => p.id), talk: ["talk"] };
  }

  // An animal that sits has its front legs behind its head, and a paw at its cheek or chin in front of it.
  const paws = kind === "pet" ? parts.filter((p) => within(p, "handL") || within(p, "handR")) : [];
  const out: SourcePart[] = [];
  for (const { from: _, ...part } of [...parts.filter((p) => !paws.includes(p)), ...paws]) {
    const piece = pieceOf(part)!;
    const bent = flat.get(piece);
    if (bent && part.id !== piece && !part.shape) continue;
    const shown = [...faces, "lids", "talk", ...("hand*" in looks ? ["palmL", "palmR"] : [])].includes(part.id) ? { opacity: undefined } : {};
    if (/^leg/.test(piece) && !bent?.bones) out.push(...lines.filter((l) => part.shape && l.id.startsWith(piece)));
    else if (bent && part.id === piece && !part.shape) own.has(piece) && out.push({ id: piece, ...own.get(piece) });
    else out.push({ ...part, pivot: bent ? undefined : part.pivot, ...(bent && part.shape ? { ...bent, edge: edgeOf(part) ?? (folds(part, bent.bones) ? part.id : undefined) } : {}), ...own.get(part.id), ...shown });
    if (part.id === "head") out.push(...groups.values());
  }
  // A leg that brings a paw to the face is in front of the head too. Lying down it is under the chin, so it is there twice.
  const leg = out.filter((p) => p.shape && p.bones && p.id.startsWith("armL-"));
  if (paws.length && leg.length) {
    const over = (id: string) => id.replace("armL", "overL");
    out.splice(out.findIndex((p) => paws.some(({ id }) => id === p.id)), 0, ...leg.map((p) => ({ ...p, id: over(p.id), edge: p.edge && over(p.edge) })));
    looks.armL = { behind: leg.map((p) => p.id), front: leg.map((p) => over(p.id)) };
  }

  if (scene) for (const part of [...handles, ...out]) part.parent ??= scene.parent;
  const taken = new Set([...handles, ...out].map((p) => named(p.id)));
  const twice = [...(scene?.behind ?? []), ...(scene?.before ?? [])].filter((p) => taken.has(p.id)).map((p) => `"${p.id}"`);
  if (twice.length) throw new Error(`the character needs the name ${twice.join(", ")} for itself. Call that something else in the scene`);
  const write = (list: SourcePart[]) => list.map((p) => `    ${inline(p)}`).join(",\n");
  const file = ([left, up, right, down]: number[]) => {
    const all = [...handles, ...out].map((p) => (p.parent || !(left || up) ? p : { ...p, offset: [left, up] as Vec }));
    const fields = [
      `"format": 1`, `"name": ${JSON.stringify(source.name)}`, `"size": ${inline([width + left + right, height + up + down])}`, `"use": ["${kind}"]`, ...(style ? [`"style": "${style}"`] : []),
      ...(source.colors ? [`"colors": ${inline(source.colors)}`] : []),
      ...(eyes.length ? [named(`"rig": ${inline({ eyes })}`)] : []),
      ...(Object.keys(looks).length ? [named(`"looks": {\n${Object.entries(looks).map(([name, l]) => `    "${name}": ${inline(l)}`).join(",\n")}\n  }`)] : []),
      ...(animal ? [`"motions": {${LEGS.every((leg) => animal.legs[leg].stub) ? `\n    // Short legs trot. Without this line it walks slowly, one foot after the other.\n    "walk": ${inline(trot(animal))},` : ""}\n    // Its own way down, worked out from its measures. The rest is borrowed.\n    "sit": ${inline(sit(animal))}\n  }`] : []),
      `"parts": [\n${scene?.behind.length ? `    // What is behind it.\n${write(scene.behind)},\n\n` : ""}    // What it turns and bends around. None of these is drawn.\n${named(write(all.slice(0, handles.length)))},\n\n    // The drawing, from back to front.\n${named(write(all.slice(handles.length)))}${scene?.before.length ? `,\n\n    // What is in front of it.\n${write(scene.before)}` : ""}\n  ]`,
    ];
    return `{\n  ${fields.join(",\n  ")}\n}\n`;
  };
  // Room for its widest somersault and highest jump, which nobody draws an empty margin for.
  const still = load(file([0, 0, 0, 0])).doc;
  // A scene is as large as it is drawn.
  if (!still || scene) return { source: file([0, 0, 0, 0]), notes: notes.map(named) };
  const far = reach(still);
  const spare = Math.max(width, height) * 0.02;
  const room = [-far.minX, -far.minY, far.maxX - width, far.maxY - height].map((over) => Math.max(0, Math.ceil((over + spare) / 10) * 10));
  const [left, up, right, down] = room;
  if (Math.max(...room)) notes.push(`The canvas is now ${width + left + right} by ${height + up + down}, so that its jumps fit${left || up ? `, and the character has moved ${[left && `${left} to the right`, up && `${up} down`].filter(Boolean).join(" and ")}` : ""}`);
  return { source: file(room), notes: notes.map(named) };

  /** The shape that a stroke runs round, so that it doesn't show where an arm or a leg folds over itself. */
  function edgeOf({ id, shape, fill, stroke }: SourcePart): string | undefined {
    if (!stroke || typeof shape !== "string" || /^(torso|neck)$/.test(pieceOf(byId.get(id))!)) return;
    if (fill) return id;
    const outline = (d: string) => parsePath(d).flatMap((c) => Array.from({ length: 60 }, (_, k) => measure(shut(c))(k / 59)));
    const line = outline(shape);
    return parts.find((p) => p.parent === byId.get(id)!.parent && p.fill && !p.stroke && typeof p.shape === "string" && ((round) => line.filter(([x, y]) => round.some(([a, b]) => Math.hypot(a - x, b - y) < stroke.width)).length > line.length * 0.9)(outline(p.shape)))?.id;
  }

  /** The two ends of the outline of a sleeve that is open at the shoulder: at the neck and in the armpit. */
  function endsOf(arm: string): [Vec, Vec] | undefined {
    const line = shapes(arm).map((id) => byId.get(id)!).find((p) => !p.fill && edgeOf(p));
    const outline = line && parsePath(line.shape as string)[0];
    if (!outline || outline.closed) return;
    const ends: [Vec, Vec] = [outline.pts.slice(0, 2) as Vec, outline.pts.slice(-2) as Vec];
    return ends[0][1] <= ends[1][1] ? ends : [ends[1], ends[0]];
  }

  /** Whether this is a leg without an outline and with a knee, which would show a hole where it folds. */
  function folds({ id, fill, stroke }: SourcePart, bones: SourcePart["bones"]): boolean {
    const leg = pieceOf(byId.get(id))!;
    return side && /leg/i.test(leg) && !!bones && !Array.isArray(bones) && typeof fill === "string" && !stroke && !shapes(leg).some((other) => edgeOf(byId.get(other)!) === id);
  }

  /** The middle of where two pieces lie on each other. */
  function meeting(a: Uint8Array, b: Uint8Array): Vec | undefined {
    const both = [...a.keys()].filter((k) => a[k] & b[k]);
    return both.length ? [0, 1].map((n) => both.reduce((sum, k) => sum + ((n ? Math.floor(k / columns) : k % columns) + 0.5) / scale, 0) / both.length) as Vec : undefined;
  }

  /** Where an animal's legs, back and neck turn. */
  function skeleton() {
    const center: Vec = [(torso.minX + torso.maxX) / 2, (torso.minY + torso.maxY) / 2];
    const legs = Object.fromEntries(LEGS.map((name) => {
      const long = lineOf(`${name}Leg`, center);
      const line = trim(long.points, long.thick / 2, 0);
      const ankle = meeting(mask(`${name}Leg`), mask(`${name}Paw`)) ?? line.at(-1)!;
      const [hip] = line;
      const [dx, dy] = [ankle[0] - hip[0], ankle[1] - hip[1]];
      const size = Math.hypot(dx, dy);
      const stub = size < long.thick * 1.6;
      // A short one hangs from higher up, or its thigh would lie flat when it sits.
      if (name.startsWith("fore") || stub) return [name, { hip: stub ? trim(long.points, long.thick * 0.25, 0)[0] : hip, ankle, stub, thick: long.thick }];
      // The heel is where the leg stands out furthest to the back. A leg without one has only a knee.
      const places = line.map(([x, y]) => ({ x, y, down: ((x - hip[0]) * dx + (y - hip[1]) * dy) / size ** 2, out: ((y - hip[1]) * dx - (x - hip[0]) * dy) / size })).filter(({ down }) => down > 0.4 && down < 0.75);
      const far = places.reduce((best, p) => (p.out > best.out ? p : best), { x: 0, y: 0, down: 0, out: size * 0.07 });
      if (!far.down) notes.push(`"${name}Leg" has a knee but no heel, because it runs almost straight. If it should have one, draw it so that the middle of the leg stands out to the back by ${Math.ceil(size * 0.07) + 2} or more below the knee. Now that is ${Math.max(0, Math.round(Math.max(...places.map(({ out }) => out))))}`);
      return [name, { hip, ...(far.down && { hock: [far.x, far.y] as Vec }), ankle, stub, thick: long.thick }];
    })) as Record<string, { hip: Vec; hock?: Vec; ankle: Vec; stub: boolean; thick: number }>;
    const x = LEGS.reduce((sum, name) => sum + legs[name].hip[0] / 4, 0);
    const column = [...mask("torso").keys()].filter((k) => k % columns === Math.floor(x * scale) && mask("torso")[k]).map((k) => Math.floor(k / columns) / scale);
    const neck = meeting(mask("head"), mask("torso")) ?? meeting(mask("head"), mask("neck")) ?? ([box("head").minX, box("head").maxY] as Vec);
    return { legs, neck, back: [x, column[0] + (column.at(-1)! - column[0]) * 0.4] as Vec };
  }

  /** The head nods with each pair of feet. */
  function trot({ legs }: ReturnType<typeof skeleton>): SourceMotion {
    const { hip, ankle } = legs.foreNear;
    const nod = round(Math.hypot(ankle[0] - hip[0], ankle[1] - hip[1]) * 0.03);
    const sway = (low: number, high: number): [number, number, "sine"?][] => [[0, low], [0.14, high, "sine"], [0.28, low, "sine"], [0.42, high, "sine"], [0.56, low, "sine"]];
    return { loop: true, beats: [{ do: "trot", for: 0.56 }], tracks: { "head.rotate": sway(1, 3), "head.y": sway(nod / 2, -nod) } };
  }

  /** Sits it down: the back leans until the rump is on the ground, and the hind feet lie flat up to the heel. */
  function sit({ legs, back }: ReturnType<typeof skeleton>): SourceMotion {
    const turned = ([x, y]: Vec, [px, py]: Vec, degrees: number): Vec => {
      const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      return [px + (x - px) * cos - (y - py) * sin, py + (x - px) * sin + (y - py) * cos];
    };
    const pixels = (piece: string) => [...mask(piece).keys()].filter((k) => mask(piece)[k]).map((k): Vec => [(k % columns) / scale, (Math.floor(k / columns) + 1) / scale]);
    const shoulder = legs.foreNear.hip;
    const rump = pixels("torso").filter(([x]) => x < (back[0] + legs.hindNear.hip[0]) / 2);
    const lowest = (points: Vec[]) => points.reduce((low, [, y]) => Math.max(low, y), -Infinity);
    /** Where something on the hips goes when they lean by so much, and the rest of the body by less. */
    const LESS = 0.7;
    const down = (p: Vec, lean: number) => {
      const to = turned(back, shoulder, -lean * LESS);
      return turned([p[0] + to[0] - back[0], p[1] + to[1] - back[1]], to, -lean);
    };
    let lean = 0;
    while (lean < 70 && lowest(rump.map((p) => down(p, lean))) < ground) lean++;
    const base = handles.find((p) => p.id === "body")!.pivot!;
    const chest = lean * LESS;
    const moved = turned(shoulder, base, -chest);
    const pose: Record<string, number> = {
      "body.x": shoulder[0] - moved[0], "body.y": shoulder[1] - moved[1], "body.rotate": -chest, "hips.rotate": chest - lean, "head.rotate": chest * 0.9,
    };
    for (const name of ["hindNear", "hindFar"]) {
      const { hip, hock, ankle, stub, thick } = legs[name];
      if (!hock) {
        pose[`${name}Paw.x`] = down(hip, lean)[0] + (stub ? Math.hypot(ankle[0] - hip[0], ankle[1] - hip[1]) * 0.7 : thick * 0.8) - ankle[0];
        continue;
      }
      const [dx, dy] = [hock[0] - ankle[0], hock[1] - ankle[1]];
      const size = Math.hypot(dx, dy);
      const low = Math.max(0, ground - thick * 0.45 - ankle[1]);
      const lying = Math.atan2(low, -Math.sqrt(size ** 2 - Math.min(size, low) ** 2));
      pose[`${name}Paw.x`] = down(hip, lean)[0] - size * 0.1 - (ankle[0] + size * Math.cos(lying));
      pose[`${name}Heel.rotate`] = (((lying - Math.atan2(dy, dx)) * 180) / Math.PI - 360) % 360;
    }
    if (has("tail")) {
      const tail = pixels("tail");
      const root = own.get("tail")!.pivot ?? parsePath(own.get("tail")!.hose!.path as string)[0].pts.slice(0, 2) as Vec;
      const from = down(root, lean);
      const lying = (up: number) => lowest(tail.map((p) => turned([p[0] + from[0] - root[0], p[1] + from[1] - root[1]], from, up - lean)));
      let up = lean * 0.3;
      while (up < 180 && lying(up) > ground) up += 2;
      pose["tail.rotate"] = up;
    }
    // The hind feet step forwards, the far one first.
    const lift = round((ground - shoulder[1]) * 0.05);
    const step = (name: string, start: number): Beat[] => [
      { at: start, for: 0.12, ease: "sineOut", pose: { [`${name}Paw.y`]: -lift } },
      { at: start + 0.26, for: 0.12, ease: "sineIn", pose: { [`${name}Paw.y`]: 0 } },
      { at: start, for: 0.38, ease: "sine", pose: { [`${name}Paw.x`]: round(pose[`${name}Paw.x`]) } },
    ];
    const rest = Object.fromEntries(Object.entries(pose).filter(([prop]) => !prop.endsWith("Paw.x")).map(([prop, v]) => [prop, round(v)]));
    return { beats: [{ for: 0.55, ease: "inOut", pose: rest }, ...step("hindFar", 0.02), ...step("hindNear", 0.14)] };
  }

  /** A quarter of the ball, which is the usual way, takes the far eye over the edge of a face as wide as it is high. */
  function glance(turn: NonNullable<SourcePart["turn"]>): NonNullable<SourcePart["turn"]> {
    return { ...turn, by: [round(turn.ball[2] * 0.17), round(turn.ball[3] * 0.14)] };
  }

  /** The oval that the face fills. What stands up beside the middle of the skull, such as ears drawn in one piece with it, isn't part of it. */
  function ball(): NonNullable<SourcePart["turn"]> {
    const bone = maskOf("skull", inside(skull));
    const center = (face.minX + face.maxX) / 2;
    const crown = area(bone.map((v, k) => (Math.abs((k % columns) / scale - center) < (face.maxX - face.minX) * 0.05 ? v : 0))).minY;
    const [largest] = inside(skull).filter((id) => byId.get(id)!.fill).sort((a, b) => size(b) - size(a));
    return { ball: [center, (crown + face.maxY) / 2, (face.maxX - face.minX) / 2, (face.maxY - crown) / 2].map(round) as [number, number, number, number], ...(largest && { skull: largest }) };
  }

  function size(id: string): number {
    return maskOf(`only ${id}`, inside(id)).reduce((sum, v) => sum + v, 0);
  }

  /** The largest thing in the head that isn't hair or a whole expression. */
  function skullOf(): string {
    const inHead = parts.filter((p) => p.parent === "head" && !FACES.includes(p.id) && !PIECE.test(p.id) && !HAIR.test(p.id) && inside(p.id).length);
    return inHead.find((p) => p.id === "skull")?.id ?? inHead.reduce<string>((best, p) => (best === "head" || size(p.id) > size(best) ? p.id : best), "head");
  }

  function findEyes(): string[] {
    const near = parts.filter((p) => p.shape && within(p, faces.includes("calm") ? "calm" : "head") && !within(p, "lids") && !within(p, "talk") && (faces.includes("calm") || !faces.some((f) => within(p, f))));
    if (!byId.has("lids")) return near.filter((p) => /eye|iris|pupil|glint/i.test(p.id) && !/brow/i.test(p.id)).map((p) => p.id);
    const lids = box("lids");
    const filled = near.filter((p) => p.fill);
    const level = (a: Area) => (a.minY + a.maxY) / 2;
    const found = filled.filter((p) => {
      const a = box(p.id);
      return a.maxY - a.minY < tall * 0.4 && Math.abs(level(a) - level(lids)) < Math.max(a.maxY - a.minY, lids.maxY - lids.minY) * 0.6 && a.maxX > lids.minX && a.minX < lids.maxX;
    });
    // Lashes are lines that touch an eye and go no further than its size. Glasses go round it.
    const lashes = near.filter((p) => !p.fill && p.stroke && !/brow/i.test(p.id) && found.some((e) => {
      const [a, b] = [box(p.id), box(e.id)];
      const reach = (b.maxX - b.minX) * 0.4;
      return a.minX < b.maxX + reach && a.maxX > b.minX - reach && a.minY < b.maxY && a.maxY > b.minY && a.maxX - a.minX < (b.maxX - b.minX) * 1.2 && a.maxY - a.minY < (b.maxY - b.minY) * 0.6;
    }));
    // Glints sit off centre, but on an eye.
    const on = filled.filter((p) => !found.includes(p) && found.some((e) => {
      const [a, b] = [box(p.id), box(e.id)];
      return a.minX >= b.minX && a.maxX <= b.maxX && a.minY >= b.minY && a.maxY <= b.maxY;
    }));
    return near.filter((p) => found.includes(p) || on.includes(p) || lashes.includes(p)).map((p) => p.id);
  }
}

/** Takes away groups that only wrap other pieces, and names that are needed for something else. */
function untangle(source: SourcePart[]): (SourcePart & { from: string })[] {
  const parts = source.map((p) => ({ ...p, from: p.id }));
  const rename = (from: string, to: string) => {
    for (const p of parts) {
      if (p.id === from) p.id = to;
      if (p.parent === from) p.parent = to;
    }
  };
  if (!parts.some((p) => p.id === "torso")) rename("body", "torso");
  for (const id of [...TAKEN, "body"]) rename(id, `${id}-art`);
  const find = (id?: string) => parts.find((p) => p.id === id);
  const wraps = (group: SourcePart) => parts.some((p) => {
    if (!PIECE.test(p.id)) return false;
    for (let up = find(p.parent); up; up = find(up.parent)) {
      if (up === group) return true;
      if (PIECE.test(up.id)) return false;
    }
    return false;
  });
  for (const group of parts.filter((p) => !p.shape && !PIECE.test(p.id) && wraps(p))) {
    for (const p of parts) if (p.parent === group.id) p.parent = group.parent;
    parts.splice(parts.indexOf(group), 1);
  }
  return parts;
}

interface Spine {
  /** Along the middle, from the end nearest to the body. */
  points: Vec[];
  length: number;
  thick: number;
  /** Whether it is about as thick all along. */
  even: boolean;
}

/** The middle line of something drawn as a line already. */
function pen({ shape, stroke }: SourcePart, near: Vec): Spine | undefined {
  const contours = typeof shape === "string" ? parsePath(shape) : [];
  if (contours.length !== 1 || contours[0].closed || typeof stroke?.width !== "number") return;
  const { width } = stroke;
  const at = measure(contours[0]);
  const points = Array.from({ length: 25 }, (_, k): Vec => at(k / 24));
  if (Math.hypot(points[0][0] - near[0], points[0][1] - near[1]) > Math.hypot(points[24][0] - near[0], points[24][1] - near[1])) points.reverse();
  // With its round ends.
  const beyond = ([x, y]: Vec, [px, py]: Vec): Vec => {
    const step = width / 2 / (Math.hypot(x - px, y - py) || 1);
    return [x + (x - px) * step, y + (y - py) * step];
  };
  const line = [beyond(points[0], points[1]), ...points, beyond(points[24], points[23])];
  return { points: line, length: line.reduce((sum, [x, y], k) => (k ? sum + Math.hypot(x - line[k - 1][0], y - line[k - 1][1]) : 0), 0), thick: width, even: true };
}

/** The middle line of a long shape, however it curves. */
function spine(mask: Uint8Array, columns: number, scale: number, near: Vec): Spine {
  const place = (k: number): Vec => [((k % columns) + 0.5) / scale, (Math.floor(k / columns) + 0.5) / scale];
  const away = (k: number) => Math.hypot(place(k)[0] - near[0], place(k)[1] - near[1]);
  const flood = (from: number) => {
    const d = new Float64Array(mask.length).fill(Infinity);
    d[from] = 0;
    for (const queue = [from]; queue.length; ) {
      const next: number[] = [];
      for (const k of queue)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const [x, n] = [(k % columns) + dx, k + dx + dy * columns];
          if (x < 0 || x >= columns || !mask[n]) continue;
          const by = d[k] + Math.hypot(dx, dy);
          if (by < d[n] - 1e-9) next.push(((d[n] = by), n));
        }
      queue.splice(0, queue.length, ...new Set(next));
    }
    return d;
  };
  const farthest = (d: Float64Array) => d.reduce((best, v, k) => (v < Infinity && v > d[best] ? k : best), d.indexOf(0));
  const one = farthest(flood(mask.indexOf(1)));
  const other = farthest(flood(one));
  const tip = away(one) > away(other) ? one : other;
  // Measured from the free end, because the end at the body is often cut at an angle.
  const d = flood(tip);
  const long = d[farthest(d)];
  const count = 24;
  const bins = Array.from({ length: count }, () => [0, 0, 0]);
  d.forEach((v, k) => {
    if (v === Infinity) return;
    const bin = bins[Math.min(count - 1, Math.floor((v / long) * count))];
    const [x, y] = place(k);
    (bin[0] += x), (bin[1] += y), bin[2]++;
  });
  const widths = bins.map(([, , n]) => n / (long / count) / scale);
  const thick = [...widths].sort((a, b) => a - b)[Math.floor(count * 0.6)];
  const length = long / scale;
  const middle = widths.filter((_, k) => (k + 0.5) / count > (thick * 0.6) / length && 1 - (k + 0.5) / count > (thick * 0.6) / length);
  return {
    points: bins.map(([x, y, n]): Vec => [x / n, y / n]).reverse(), length, thick,
    even: middle.length > 0 && Math.max(...middle) < Math.min(...middle) * 1.25,
  };
}

/** A line with some of its length taken off each end. */
function trim(points: Vec[], start: number, end: number): Vec[] {
  const cut = (list: Vec[], by: number): Vec[] => {
    let left = by;
    for (let k = 1; k < list.length; k++) {
      const step = Math.hypot(list[k][0] - list[k - 1][0], list[k][1] - list[k - 1][1]);
      if (step > left) {
        const t = left / step;
        return [[list[k - 1][0] + (list[k][0] - list[k - 1][0]) * t, list[k - 1][1] + (list[k][1] - list[k - 1][1]) * t], ...list.slice(k)];
      }
      left -= step;
    }
    return list.slice(-2);
  };
  return cut(cut(points, start).reverse(), end).reverse();
}

/** The single curve that lies closest to a row of points. */
function curve(points: Vec[], round: (v: number) => number): string {
  const steps = points.map((p, k) => (k ? Math.hypot(p[0] - points[k - 1][0], p[1] - points[k - 1][1]) : 0));
  const total = steps.reduce((a, b) => a + b, 0);
  let gone = 0;
  const ts = steps.map((s) => (gone += s) / total);
  const [first, last] = [points[0], points.at(-1)!];
  let [aa, ab, bb] = [0, 0, 0];
  const [ra, rb]: Vec[] = [[0, 0], [0, 0]];
  points.forEach((p, k) => {
    const [t, u] = [ts[k], 1 - ts[k]];
    const [a, b] = [3 * u * u * t, 3 * u * t * t];
    (aa += a * a), (ab += a * b), (bb += b * b);
    for (const n of [0, 1]) {
      const left = p[n] - u ** 3 * first[n] - t ** 3 * last[n];
      (ra[n] += a * left), (rb[n] += b * left);
    }
  });
  const det = aa * bb - ab * ab;
  const [one, two] = [0, 1].map((k) => [0, 1].map((n) => (k ? aa * rb[n] - ab * ra[n] : bb * ra[n] - ab * rb[n]) / det));
  return `M${first.map(round).join(" ")}C${[...one, ...two, ...last].map(round).join(" ")}`;
}

/** Where an ear joins the head, and its far end. */
function ends(ear: Uint8Array, head: Uint8Array, columns: number, scale: number, center: Vec): [Vec, Vec] {
  const place = (k: number): Vec => [((k % columns) + 0.5) / scale, (Math.floor(k / columns) + 0.5) / scale];
  const pixels = [...ear.keys()].filter((k) => ear[k]);
  const away = (k: number, from: Vec) => Math.hypot(place(k)[0] - from[0], place(k)[1] - from[1]);
  const shared = pixels.filter((k) => head[k]);
  const root: Vec = shared.length
    ? [0, 1].map((n) => shared.reduce((sum, k) => sum + place(k)[n], 0) / shared.length) as Vec
    : place(pixels.reduce((best, k) => (away(k, center) < away(best, center) ? k : best)));
  return [root, place(pixels.reduce((best, k) => (away(k, root) > away(best, root) ? k : best)))];
}
