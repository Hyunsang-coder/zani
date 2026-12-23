import assert from "node:assert/strict";
import { test } from "node:test";
import { checkMotion } from "../src/checks.ts";
import { compile } from "../src/compile.ts";
import type { Doc } from "../src/doc.ts";
import { library } from "../src/file.ts";
import { fit } from "../src/moves.ts";
import { flatten } from "../src/path.ts";
import { Player, solo } from "../src/player.ts";
import type { Source, SourceMotion } from "../src/source.ts";
import { figure, moves } from "./helpers.ts";

const problems = (source: Source, libraries = {}) => compile(source, libraries).problems.map((p) => `${p.path.join(".")}: ${p.message}`).join("\n");
const make = (extra: Partial<Source> = {}, libraries: Record<string, Source> = {}) => {
  const { doc, problems: found } = compile(figure(extra), libraries);
  assert.ok(doc, JSON.stringify(found));
  return doc;
};
/** What a motion does to one property, as [time, value] keys. */
const keys = (motion: SourceMotion, prop: string, extra: Partial<Source> = {}) => {
  const doc = make({ motions: { m: motion }, layers: undefined, ...extra });
  const [part, name] = prop.split(".");
  const code = ["x", "y", "rotate", "scaleX", "scaleY", "opacity", "start", "end"].indexOf(name);
  const slot = doc.slots.findIndex((s) => doc.parts[s.part].id === part && s.prop === code);
  return doc.motions[0].tracks.find((t) => t.slot === slot)?.keys.map((k) => [k.t, k.v]);
};
const pivots = (player: Player) => new Map(player.doc.parts.map((p, i) => [p.id, [Math.round(player.world[i * 6 + 4]), Math.round(player.world[i * 6 + 5])]]));

test("a twin is the mirror image of its part", () => {
  const player = new Player(make());
  const at = pivots(player);
  assert.deepEqual(at.get("footL"), [80, 180]);
  assert.deepEqual(at.get("footR"), [120, 180]);
  const xs = player.outline(player.doc.parts.findIndex((p) => p.id === "footR"))[0].filter((_, k) => k % 2 === 0);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [112, 134], "the foot points outwards on both sides");
});

test("a twin that hangs on one joint hangs on the same joint of the other side", () => {
  const { parts } = figure();
  const doc = make({ parts: [...parts, { id: "watchL", parent: "armL:3", pivot: [70, 110], mirror: "twin" }] });
  assert.equal(doc.parts[doc.parts.find((p) => p.id === "watchR")!.parent].id, "armR:3");
});

test("moving the whole character with an offset changes nothing else", () => {
  const { parts } = figure();
  const arm = { id: "coatL", parent: "body", shape: "M66 88L74 88L74 130L66 130Z", bones: ["armL:1", "armL:2", "armL:3", "armL:4"], fill: "#000000" };
  const outline = (offset?: [number, number]) => {
    const doc = make({ parts: [...parts, arm].map((p) => (p.parent === undefined && offset ? { ...p, offset } : p)), motions: { m: { tracks: { "armL.curl": [[0, 80]] } } }, layers: undefined });
    return new Player(solo(doc, 0)).outline(doc.parts.findIndex((p) => p.id === "coatL"))[0];
  };
  outline([0, 100]).forEach((v, k) => assert.ok(Math.abs(v - (k % 2 ? 100 : 0) - outline()[k]) < 0.05, `point ${k}`));
});

test("a rig that names some parts leaves the usual names for the rest", () => {
  const { rig, problems } = compile(figure({ rig: { eyes: ["head"] } }));
  assert.deepEqual(problems, []);
  assert.deepEqual([rig.root, rig.body, rig.eyes, rig.feet], ["root", "body", ["head"], ["footL", "footR"]]);
});

test("a star in a name moves both sides, each its own way", () => {
  const beat: SourceMotion = { beats: [{ pose: { "foot*.x": -5, "foot*.y": -3 }, for: 0.3 }] };
  assert.deepEqual([keys(beat, "footL.x")!.at(-1), keys(beat, "footR.x")!.at(-1)], [[0.3, -5], [0.3, 5]]);
  assert.deepEqual([keys(beat, "footL.y")!.at(-1), keys(beat, "footR.y")!.at(-1)], [[0.3, -3], [0.3, -3]]);
});

test("a joined half completes its shape without cutting holes", () => {
  const doc = make({ parts: [{ id: "wings", shape: "M60 50L90 50L90 80Z", fill: "#000000", mirror: "join" }], looks: undefined, motions: {}, layers: undefined, inputs: {} });
  const area = (p: number[]) => { let sum = 0; for (let k = 0; k < p.length; k += 6) sum += p[k] * p[(k + 7) % p.length] - p[(k + 6) % p.length] * p[k + 1]; return sum; };
  const [a, b] = new Player(doc).outline(0);
  assert.equal(Math.sign(area(a)), Math.sign(area(b)));
});

test("mirroring mistakes are explained", () => {
  assert.match(problems(figure({ parts: [{ id: "arm", mirror: "twin" }] })), /end the name in L: "armL"/);
  assert.match(problems(figure({ parts: [{ id: "a", mirror: "both" as never }] })), /must be "twin".*or "join"/);
});

test("a hose bends along its whole length, and its end carries what hangs on it", () => {
  const player = new Player(solo(make({ motions: { m: { tracks: { "armL.curl": [[0, 90]] } } }, layers: undefined }), 0));
  const at = pivots(player);
  assert.deepEqual(at.get("armL:1"), [70, 90], "the root stays put");
  assert.deepEqual(at.get("handL"), at.get("armL:end"));
  const [x, y] = [at.get("handL")![0] - 70, at.get("handL")![1] - 90];
  assert.ok(x < -15 && y < 38, `curls away from hanging straight down, to ${x}, ${y}`);
  const straight = keys({ beats: [{ pose: { "armL.curl": 90 }, for: 0.3 }] }, "armL:2.rotate")!.at(-1)!;
  assert.equal(straight[1], 30, "each of the three later joints takes a third");
});

test("a hose can gather its bend, stretch, and be moved as one part", () => {
  const gathered = figure({ layers: undefined, motions: { m: { beats: [{ pose: { "armL.curl": 90 }, for: 0.3 }] } } });
  gathered.parts.find((p) => p.id === "armL")!.hose = { path: "M70 90L70 130", width: 10, joints: 5, bend: 0.5, soft: 0.1 };
  const doc = compile(gathered).doc!;
  const turn = (n: number) => doc.motions[0].tracks.find((t) => doc.parts[doc.slots[t.slot].part].id === `armL:${n}` && doc.slots[t.slot].prop === 2)!.keys.at(-1)!.v;
  assert.ok(turn(3) > turn(2) * 2 && turn(3) > turn(5) * 2);
  const longer = new Player(solo(make({ motions: { m: { tracks: { "armL.stretch": [[0, 0.5]] } } }, layers: undefined }), 0));
  assert.equal(pivots(longer).get("handL")![1], 90 + 60);
  assert.deepEqual(keys({ beats: [{ pose: { "armL.rotate": 20 }, for: 0.3 }] }, "armL:1.rotate")!.at(-1), [0.3, 20]);
});

test("a hose trails: the end arrives after the root", () => {
  const beats = [{ pose: { "armL.rotate": 20, "armL.curl": 30, "handL.rotate": 5 }, for: 0.3 }];
  assert.equal(keys({ beats }, "armL:1.rotate")!.at(-1)![0], 0.3);
  assert.equal(keys({ beats }, "armL:4.rotate")!.at(-1)![0], 0.36);
  assert.equal(keys({ beats }, "handL.rotate")!.at(-1)![0], 0.38);
  assert.equal(keys({ lag: { "arm*": 0.2 }, beats }, "handL.rotate")!.at(-1)![0], 0.5);
});

test("tapping anything on a hose taps the hose", () => {
  const doc = make({ taps: { armL: "cheer" } });
  for (const [x, y] of [[70, 120], [70, 95], [70, 137]]) {
    const player = new Player(doc);
    assert.ok(player.tap(x, y), `at ${x}, ${y}`);
  }
  assert.ok(!new Player(doc).tap(130, 120), "the other arm isn't listening");
});

test("a shape can follow a stretch of a hose", () => {
  const doc = make();
  const sleeve = doc.parts.find((p) => p.id === "sleeveL")!;
  assert.ok(sleeve.skin, "it bends with the arm");
  const ys = new Player(doc).outline(doc.parts.indexOf(sleeve))[0].filter((_, k) => k % 2);
  assert.ok(Math.max(...ys) > 108 && Math.max(...ys) < 116, `covers the upper half, down to ${Math.max(...ys)}`);
});

test("looks take turns, change at once and show their own parts", () => {
  const doc = make({ motions: { idle: {  beats: [{ do: "hold" }] }, cheer: { look: { face: "happy" }, beats: [{ do: "hold", for: 0.4 }] } } });
  const player = new Player(doc);
  const alpha = (id: string) => player.alpha[doc.parts.findIndex((p) => p.id === id)];
  assert.deepEqual([alpha("smile"), alpha("grin")], [1, 0]);
  player.fire("cheer");
  player.step();
  assert.deepEqual([alpha("smile"), alpha("grin")], [0, 1], "no moment shows both or neither");
  for (let k = 0; k < 90; k++) player.step();
  assert.deepEqual([alpha("smile"), alpha("grin")], [1, 0]);
});

test("what a look nudges still moves smoothly when motions move it too", () => {
  const doc = make({ motions: { idle: { beats: [{ do: "hold" }] }, cheer: { look: { face: "happy" }, beats: [{ pose: { "head.y": 30 }, for: 0.3 }, { pose: { "head.y": 0 }, for: 0.3 }] } } });
  const player = new Player(doc), head = doc.parts.findIndex((p) => p.id === "head");
  let last = 0, most = 0;
  player.fire("cheer");
  for (let k = 0; k < 90; k++) {
    if (k === 30) player.fire("cheer");
    player.step();
    const y = player.world[head * 6 + 5];
    if (k) most = Math.max(most, Math.abs(y - last));
    last = y;
  }
  assert.ok(most < 3, `it moves ${most} units in one frame`);
});

test("a look can change in the middle of a motion", () => {
  const motion: SourceMotion = { beats: [{ do: "hold", for: 0.2 }, { look: { face: "happy" } }, { do: "hold", for: 0.2 }] };
  assert.deepEqual(keys(motion, "grin.opacity"), [[0, 0], [0.2, 1]]);
  assert.match(problems(figure({ motions: { m: { look: { face: "hapy" } } } })), /no look called "hapy"\. Did you mean "happy"\?/);
  assert.match(problems(figure({ motions: { m: { look: { fase: "happy" } } } })), /no looks called "fase"\. Did you mean "face"\?/);
});

test("a loop starts where it ends", () => {
  const loop: SourceMotion = { loop: true, beats: [{ pose: { "body.y": 5 }, for: 0.3 }, { pose: { "body.y": -5 }, for: 0.3 }] };
  assert.deepEqual(keys(loop, "body.y"), [[0, -5], [0.3, 5], [0.6, -5]]);
});

test("alternate plays it again the other way round", () => {
  const step: SourceMotion = { loop: true, alternate: true, beats: [{ pose: { "body.rotate": 6, "footL.y": -8 }, for: 0.2 }, { pose: { "body.rotate": 0, "footL.y": 0 }, for: 0.2 }] };
  assert.deepEqual(keys(step, "body.rotate"), [[0, 0], [0.2, 6], [0.4, 0], [0.6, -6], [0.8, 0]]);
  assert.deepEqual(keys(step, "footR.y"), [[0.4, 0], [0.6, -8], [0.8, 0]]);
});

test("in a loop, what trails behind comes round to the start", () => {
  const swing: SourceMotion = { loop: true, lag: { head: 0.1 }, beats: [{ pose: { "head.rotate": 10 }, for: 0.3, ease: "linear" }, { pose: { "head.rotate": 0 }, for: 0.3, ease: "linear" }] };
  const all = keys(swing, "head.rotate")!;
  const doc = make({ motions: { m: swing }, layers: undefined });
  assert.equal(doc.motions[0].duration, 0.6);
  assert.ok(Math.abs(all[0][1] - 10 / 3) < 0.05, `starts on its way down, at ${all[0][1]}`);
  assert.ok(Math.abs(all[0][1] - all.at(-1)![1]) < 0.05 && all.at(-1)![0] === 0.6);
});

test("moves are borrowed, scaled, and skipped where the character has no such part", () => {
  const doc = make({ use: ["moves"], motions: {}, layers: undefined, inputs: {} }, { moves });
  assert.deepEqual(doc.motions.map((m) => m.id), ["idle", "wave"], "there is no tail to wag");
  assert.deepEqual(doc.inputs.map((i) => i.id), ["hello"]);
  const wave = doc.motions[1].tracks.find((t) => doc.parts[doc.slots[t.slot].part].id === "body")!;
  assert.equal(wave.keys.at(-1)!.v, -10, "made for a character twice this size");
  const player = new Player(doc);
  player.fire("hello");
  player.step();
  assert.deepEqual(player.states, ["wave"]);
});

test("moves fit the skeleton, not the canvas around it", () => {
  const lib = { ...moves, parts: [{ id: "root", pivot: [200, 360] }, { id: "head", pivot: [200, 310] }] } as Source;
  const doc = make({ use: ["moves"], motions: {}, layers: undefined, inputs: {} }, { moves: lib });
  const wave = doc.motions[1].tracks.find((t) => doc.parts[doc.slots[t.slot].part].id === "body")!;
  assert.equal(wave.keys.at(-1)!.v, -40, "this head is 100 above the root, theirs is 50");
});

test("a raised arm points the same way, however far it stands out at rest", () => {
  const lib = { ...moves, parts: [{ id: "root", pivot: [100, 180] }, { id: "head", pivot: [100, 80] }, { id: "armL", pivot: [80, 90], tip: [80, 130] }], motions: { ...moves.motions, wave: { beats: [{ pose: { "arm*.rotate": 120 }, for: 0.2 }] } } } as Source;
  const raised = (path: string) => {
    const parts = figure().parts!.map((p) => (p.id === "armL" ? { ...p, hose: { path, width: 10 } } : p));
    const doc = make({ parts, use: ["moves"], motions: {}, layers: undefined, inputs: {} }, { moves: lib });
    const last = (id: string) => doc.motions.find((m) => m.id === "wave")!.tracks.find((t) => doc.parts[doc.slots[t.slot].part].id === id)!.keys.at(-1)!.v;
    return [last("armL:1"), last("armR:1")];
  };
  assert.deepEqual(raised("M70 90L70 130"), [120, -120]);
  assert.deepEqual(raised("M70 90L30 90"), [60, -60], "straight out to begin with, so half the way to the top is left");
});

for (const set of ["biped", "pet"]) test(`a "${set}" motion written out for a character moves it just as the borrowed one did`, () => {
  const character = figure({ use: [set], motions: {}, layers: undefined, inputs: {} });
  const lib = library(set);
  const borrowed = compile(character, { [set]: lib });
  const parts = borrowed.doc!.parts.map((p) => p.id);
  const motions = Object.fromEntries([...borrowed.loans].map(([id, loan]) => [id, fit(lib.motions![id], loan, parts, borrowed.rig, character.looks)]));
  const own = compile({ ...character, motions }, { [set]: lib });
  assert.deepEqual(own.problems, []);
  assert.equal(own.loans.size, 0);
  const all = (doc: Doc) => new Map(doc.motions.flatMap((m) => m.tracks.flatMap(({ slot, keys }) => keys.map((k, n) => [`${m.id} ${doc.parts[doc.slots[slot].part].id} ${doc.slots[slot].prop} ${n} at ${k.t}`, k.v]))));
  const [before, after] = [all(borrowed.doc!), all(own.doc!)];
  assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
  for (const [key, v] of before) assert.ok(Math.abs(after.get(key)! - v) < 0.02, `${key}: ${v} became ${after.get(key)}`);
});

test("a tail gets its own layer, and moves towards the side it is on", () => {
  const tailed = (path?: string) => make({
    parts: [...figure().parts!, ...(path ? [{ id: "tail", parent: "body", hose: { path }, shape: { along: "tail", width: 8 }, fill: "#ffcc99" }] : [])],
    use: ["biped"], motions: {}, layers: undefined, inputs: {},
  }, { biped: library("biped") });
  const droop = (doc: Doc) => {
    const { tracks } = doc.motions.find((m) => m.id === "tailDroop")!;
    return tracks.map((t) => Math.sign(t.keys.at(-1)!.v));
  };
  const [right, left] = [tailed("M130 160L170 120"), tailed("M70 160L30 120")];
  assert.ok(right.layers.some((l) => l.id === "tail"));
  assert.ok(droop(right).every((v) => v === 1), "clockwise takes a tail on the right down");
  assert.ok(droop(left).every((v) => v === -1));
  assert.ok(!tailed().layers.some((l) => l.id === "tail"));
  assert.ok(!tailed().motions.some((m) => m.id.startsWith("tail")));
});

test("scale makes the moves larger or smaller than they would be, and null takes a tap away", () => {
  const lib = { ...moves, taps: { body: "hello", head: "hello" } } as Source;
  const doc = make({ use: [{ from: "moves", scale: 0.5 }], motions: {}, layers: undefined, inputs: {}, taps: { head: null } }, { moves: lib });
  const wave = doc.motions[1].tracks.find((t) => doc.parts[doc.slots[t.slot].part].id === "body")!;
  assert.equal(wave.keys.at(-1)!.v, -5, "half of the 10 that fits this character");
  assert.deepEqual(doc.taps.map(([part]) => doc.parts[part].id), ["body"]);
});

test("borrowed arms stay clear of a head that is wider than the one they were made for", () => {
  const lib: Source = { ...moves, parts: [{ id: "head", pivot: [200, 160], shape: { ellipse: [200, 110, 60, 56] } }, { id: "armL", pivot: [140, 180], tip: [140, 260] }] };
  const arms = (rx: number, behind = true) => {
    const source = figure({ use: ["lib"] });
    source.parts.find((p) => p.id === "head")!.shape = { ellipse: [100, 55, rx, 28] };
    if (behind) source.parts.unshift(source.parts.splice(source.parts.findIndex((p) => p.id === "armL"), 1)[0]);
    return compile(source, { lib }).loans.get("wave")!.arms;
  };
  assert.deepEqual(arms(28), { rotate: 1, curl: 1, stretch: 1 });
  const { rotate, curl, stretch } = arms(60);
  assert.ok(rotate < 0.95 && curl < rotate && stretch > 1);
  assert.equal(arms(60, false).rotate, 1, "a head can't hide arms drawn in front of it");
});

test("a borrowed layer can be changed a little without being written out again", () => {
  const doc = make({ use: ["moves"], motions: {}, inputs: {}, layers: { body: { start: "wave" } } }, { moves });
  const player = new Player(doc);
  assert.deepEqual(player.states, ["wave"]);
  for (let k = 0; k < 120; k++) player.step();
  assert.deepEqual(player.states, ["idle"], "the rest of the layer is still theirs");
});

for (const set of ["biped", "pet"]) test(`the "${set}" moves work on a character that only has the standard names`, () => {
  const { doc, problems: found, rig } = compile(figure({ use: [set], motions: {}, layers: undefined, inputs: {} }), { [set]: library(set) });
  assert.deepEqual(found, []);
  assert.ok(doc!.motions.length > 6);
  // Whether it fits the canvas and overlaps at the neck is up to the character. The rest is up to the moves.
  assert.deepEqual(checkMotion(doc!, rig).filter((p) => p.level !== "hint").map((p) => p.message).filter((m) => !/edge of the canvas|comes away/.test(m)), []);
});

test("one name dresses both hands", () => {
  const hands = figure({
    parts: [...figure().parts, { id: "openL", parent: "handL", shape: { ellipse: [70, 138, 9, 9] }, fill: "#ffcc99", mirror: "twin" }, { id: "fistL", parent: "handL", shape: { ellipse: [70, 138, 6, 6] }, fill: "#ffcc99", mirror: "twin" }],
    looks: { "hand*": { fist: ["fist*"], open: ["open*"] } },
    motions: { both: { look: { "hand*": "open" }, beats: [{ do: "hold", for: 0.2 }] }, left: { look: { handL: "open" }, beats: [{ do: "hold", for: 0.2 }] } }, layers: undefined, inputs: {},
  });
  const shown = (motion: number) => {
    const doc = compile(hands).doc!, player = new Player(solo(doc, motion));
    return ["fistL", "openL", "fistR", "openR"].map((id) => player.alpha[doc.parts.findIndex((p) => p.id === id)]);
  };
  assert.deepEqual(shown(0), [0, 1, 0, 1]);
  assert.deepEqual(shown(1), [0, 1, 1, 0]);
});

test("a track as long as the whole of an alternating motion plays once", () => {
  const step: SourceMotion = { loop: true, alternate: true, duration: 0.4, beats: [{ pose: { "body.rotate": 6 }, for: 0.2 }, { pose: { "body.rotate": 0 }, for: 0.2 }], tracks: { "head.y": [[0, 0], [0.4, -9], [0.8, 0]] } };
  assert.deepEqual(keys(step, "head.y"), [[0, 0], [0.4, -9], [0.8, 0]]);
});

test("what the file says itself wins over what it borrows", () => {
  const doc = make({ use: ["moves"], motions: { wave: { beats: [{ do: "hold", for: 2 }] } }, layers: undefined, inputs: {} }, { moves });
  assert.equal(doc.motions.find((m) => m.id === "wave")!.duration, 2);
  assert.match(problems(figure({ use: ["mvoes"] })), /use\.0: can't find moves called "mvoes"/);
  assert.match(problems(figure({ use: [{ from: "moves", only: ["dance"] }] }), { moves }), /"moves" has no motion called "dance"/);
});

test("verbs for an app's own graphics", () => {
  const ui: Partial<Source> = { looks: undefined, layers: undefined, inputs: {}, parts: [{ id: "body", shape: { ellipse: [100, 100, 40, 40] }, fill: "#34c77b", stroke: { color: "#000000", width: 2 } }] };
  assert.deepEqual(keys({ beats: [{ do: "pop", at: 0.2, for: 0.3 }] }, "body.scaleX", ui), [[0, 0], [0.2, 0], [0.5, 1]]);
  assert.deepEqual(keys({ beats: [{ do: "draw", for: 0.3 }] }, "body.end", ui), [[0, -1], [0.3, 0]]);
  assert.deepEqual(keys({ loop: true, beats: [{ do: "spin", for: 1 }] }, "body.rotate", ui), [[0, 0], [1, 360]]);
  assert.deepEqual(keys({ beats: [{ do: "spin", for: 1 }, { do: "settle", for: 0.3 }] }, "body.rotate", ui)!.at(-1), [1.3, 360], "settling doesn't unwind it");
  assert.deepEqual(keys({ beats: [{ do: "pop" }, { do: "vanish" }] }, "body.opacity", ui)!.at(-1), [0.58, -1]);
  const unseen: Partial<Source> = { ...ui, parts: ui.parts!.map((p) => ({ ...p, opacity: 0 })) };
  assert.equal(keys({ beats: [{ do: "pop", for: 0.3 }] }, "body.opacity", unseen)!.at(-1)![1], 1, "what starts hidden pops into view");
});

test("the sides of a bent arm curve one way, without waves or corners", () => {
  for (const part of [{ shape: "M35 100L35 280", stroke: { color: "#000000", width: 4 } }, { shape: "M65 100L65 280", stroke: { color: "#000000", width: 4 } }, { shape: "M50 100L50 280", stroke: { color: "#000000", width: 34 } }]) {
    const player = new Player(solo(make({
      parts: [...figure().parts!, { id: "arm", hose: { path: "M50 100L50 280", joints: 8, soft: 0.3 } }, { id: "side", bones: ["arm"], ...part }],
      motions: { bend: { tracks: { "arm.curl": [[0, 80]] } } }, layers: undefined,
    }), 0));
    const [pts] = player.outline(player.doc.parts.findIndex((p) => p.id === "side"));
    const line = flatten(pts).reduce<number[][]>((out, _, k, all) => (k % 2 ? out : [...out, [all[k], all[k + 1]]]), []);
    const ways = line.slice(1).map(([x, y], k) => Math.atan2(y - line[k][1], x - line[k][0]));
    const turns = ways.slice(1).map((way, k) => Math.round((Math.atan2(Math.sin(way - ways[k]), Math.cos(way - ways[k])) * 180) / Math.PI));
    const main = Math.sign(turns.reduce((a, b) => a + b, 0));
    assert.ok(turns.every((t) => t * main >= -3 && t * main <= 20), `${part.shape} turns by ${turns}`);
  }
});

test("a hem straight across an arm stays straight while the arm stretches", () => {
  const doc = make({
    parts: [...figure().parts!, { id: "cuff", parent: "body", bones: ["armL"], shape: "M62 100H78V112H62Z", fill: "#ffffff" }, { id: "band", shape: { along: "armL", span: [0.6, 0.8], width: 14, ends: [0, 0] }, fill: "#ffffff" }],
    motions: { m: { tracks: { "armL.stretch": [[0, 0.8]] } } }, layers: undefined,
  });
  const player = new Player(solo(doc, 0));
  for (const id of ["cuff", "band"]) {
    const pts = flatten(player.outline(doc.parts.findIndex((p) => p.id === id))[0]);
    const ys = pts.filter((_, k) => k % 2);
    for (const hem of [Math.min(...ys), Math.max(...ys)]) {
      const xs = pts.filter((_, k) => k % 2 === 0 && Math.abs(pts[k + 1] - hem) < 0.01);
      assert.ok(Math.max(...xs) - Math.min(...xs) > 13, `a hem of ${id} is level for only ${Math.max(...xs) - Math.min(...xs)}`);
    }
  }
});
