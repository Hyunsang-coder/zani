import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../src/compile.ts";
import { load } from "../src/file.ts";
import { importSvg } from "../src/import-svg.ts";
import { bounds } from "../src/path.ts";
import { Player } from "../src/player.ts";
import { rigArt } from "../src/rig.ts";
import type { Source } from "../src/source.ts";
import { readFileSync } from "node:fs";
import { built } from "./helpers.ts";

const face = (extra: Partial<Source> = {}): Source => ({
  format: 1, name: "Face", size: [200, 200],
  parts: [
    { id: "head", pivot: [100, 160], turn: { ball: [100, 100, 60, 60], skull: "skull" } },
    { id: "hair", parent: "head", depth: -0.2, shape: { ellipse: [100, 90, 66, 66] }, fill: "#553322" },
    { id: "skull", parent: "head", shape: { ellipse: [100, 100, 60, 56] }, fill: "#ffcc99" },
    { id: "line", parent: "head", shape: { ellipse: [100, 100, 60, 56] }, stroke: { color: "#222222", width: 4 } },
    { id: "eyeL", parent: "head", shape: { ellipse: [76, 96, 8, 12] }, fill: "#222222" },
    { id: "eyeR", parent: "head", shape: { ellipse: [124, 96, 8, 12] }, fill: "#222222" },
    { id: "nose", parent: "head", depth: 1.3, shape: { ellipse: [100, 104, 5, 5] }, fill: "#222222" },
  ],
  inputs: { lookX: 0, lookY: 0 },
  drives: [{ input: "lookX", move: "head.turnX", from: [-1, 1], to: [-1, 1], smooth: 0 }, { input: "lookY", move: "head.turnY", from: [-1, 1], to: [-1, 1], smooth: 0 }],
  ...extra,
});

const looking = (source: Source, inputs: Record<string, number>) => {
  const doc = built(source);
  const player = new Player(doc, inputs);
  const box = (id: string) => bounds(player.outline(doc.parts.findIndex((p) => p.id === id)));
  return Object.assign(box, { x: (id: string) => (box(id).minX + box(id).maxX) / 2, y: (id: string) => (box(id).minY + box(id).maxY) / 2, wide: (id: string) => box(id).maxX - box(id).minX });
};

test("a head that looks aside moves each part by its depth, and what is on the far side gets narrower", () => {
  const [front, right] = [looking(face(), {}), looking(face(), { lookX: 1 })];
  const gone = (id: string) => right.x(id) - front.x(id);
  assert.ok(gone("nose") > gone("eyeR") + 2 && gone("eyeR") > 5, "the nose goes further than the eyes");
  assert.ok(gone("hair") < -2, "what is behind goes the other way");
  assert.ok(right.wide("eyeR") < front.wide("eyeR") * 0.9 && right.wide("eyeL") > front.wide("eyeL"));
  assert.ok(Math.abs(right("skull").maxX - front("skull").maxX) < 2, "the outline stays about where it is");
  assert.ok(right("nose").maxX < right("skull").maxX);
});

test("a head at rest is as it was drawn, and both sides are alike", () => {
  const [still, plain] = [looking(face(), {}), looking(face({ parts: face().parts.map(({ turn, depth, ...p }) => p), drives: [] }), {})];
  for (const id of ["skull", "eyeL", "nose", "hair"]) assert.deepEqual(still(id), plain(id));
  const [left, right] = [looking(face(), { lookX: -1 }), looking(face(), { lookX: 1 })];
  assert.ok(Math.abs(left.x("eyeL") - 100 + right.x("eyeR") - 100) < 0.01);
});

test("a line drawn over the outline stays on it however the head turns", () => {
  for (const look of [{ lookX: 1 }, { lookY: 1 }, { lookX: -0.6, lookY: -0.8 }] as Record<string, number>[]) {
    const at = looking(face(), look);
    assert.deepEqual(at("line"), at("skull"));
  }
});

test("glasses keep their shape, and their arms go back to the ears", () => {
  const rims = (stiff?: boolean) => face({ parts: [...face().parts, { id: "glasses", parent: "head", stiff }, { id: "rim", parent: "glasses", shape: { ellipse: [78, 96, 15, 15] }, stroke: { color: "#222222", width: 3 } }, { id: "arm", parent: "glasses", shape: "M63 96L42 94", stroke: { color: "#222222", width: 3 } }] });
  const lean = (at: ReturnType<typeof looking>, id: string) => at(id).maxY - at(id).minY;
  const [bent, whole, still] = [looking(rims(), { lookY: 1 }), looking(rims(true), { lookY: 1 }), looking(rims(true), {})];
  assert.ok(Math.abs(lean(whole, "rim") - 30) < 0.5 && Math.abs(whole.wide("rim") - 30) < 0.01, "a rim stays round");
  assert.ok(Math.abs(lean(bent, "rim") - 30) > 0.5, "which it wouldn't by itself");
  const gone = (edge: "minX" | "maxX") => whole("arm")[edge] - still("arm")[edge];
  assert.ok(Math.abs(gone("minX")) < 1 && whole.y("rim") > still.y("rim") + 5);
  assert.ok(Math.abs(whole("arm").maxY - whole.y("rim")) < 0.1, "an arm stays on its rim");
});

test("a blink shuts the eyes where they are, not where they were drawn", () => {
  const open = looking(face(), { lookY: 1 });
  const shut = looking(face({ motions: { shut: { tracks: { "eyeL.scaleY": [[0, 0.1]] } } }, layers: { eyes: { start: "shut", states: { shut: { motion: "shut" } } } } }), { lookY: 1 });
  assert.ok(Math.abs(open.y("eyeL") - shut.y("eyeL")) < 1);
});

test("a motion can turn the head, and the other way in its second half", () => {
  const doc = built(face({ motions: { peek: { alternate: true, beats: [{ pose: { "head.turnX": 1 }, for: 0.5 }, { pose: { "head.turnX": 0 }, for: 0.5 }] } }, drives: [] }));
  const values = doc.motions[0].tracks[0].keys.map((k) => k.v);
  assert.deepEqual([Math.max(...values), Math.min(...values)], [1, -1]);
  assert.equal(doc.motions[0].tracks.length, 1);
});

test("a rigged head turns with the borrowed moves instead of sliding its face", () => {
  const art = load(importSvg(readFileSync(new URL("../examples/fox/fox.svg", import.meta.url), "utf8"), "art").source);
  const { doc, problems } = load(rigArt(art.source!, art.doc!, "biped").source, true);
  assert.deepEqual(problems, []);
  const slots = doc!.slots.map((s) => `${doc!.parts[s.part].id}.${s.prop}`);
  assert.ok(slots.includes("head.11") && slots.includes("head.12"));
  assert.ok(!slots.some((s) => /^(face|front)\.[01]$/.test(s)));
  assert.ok(doc!.motions.find((m) => m.id === "wave")!.tracks.some((t) => doc!.slots[t.slot].prop === 11));
});

test("mistakes in a turning head are named", () => {
  const wrong = (turn: object) => compile(face({ parts: [{ id: "head", pivot: [100, 160], turn } as Source["parts"][number], ...face().parts.slice(1)] })).problems.map((p) => p.message).join();
  assert.match(wrong({ ball: [1, 2] }), /must be \[cx, cy, rx, ry\]/);
  assert.match(wrong({ ball: [100, 100, 60, 60], skull: "skul" }), /Did you mean "skull"/);
});
