import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { edit, load } from "../src/file.ts";
import { Player } from "../src/player.ts";
import { flipped, joints, matched, moved, still, together, uneven } from "../src/preview/joints.ts";
import { resume } from "../src/preview/resume.ts";
import type { Joint } from "../src/preview/joints.ts";
import type { Source } from "../src/source.ts";
import { built, figure } from "./helpers.ts";

const open = (source: Source, selected?: string) => joints(source, new Player(still(built(source))), selected);
const example = (name: string) => {
  const file = new URL(`../examples/${name}/${name}.motion.json`, import.meta.url);
  const text = readFileSync(file, "utf8");
  return load(text);
};
const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.11, `${a} is not ${b}`));

test("a joint that is dragged ends up under the pointer, wherever its part has been moved or turned to", () => {
  const source = figure();
  source.parts[0].offset = [12, -5];
  source.parts.find((p) => p.id === "body")!.rotate = 30;
  source.parts.find((p) => p.id === "head")!.tip = [100, 27];
  for (const joint of open(source, "smile").filter((j) => j.kind !== "elbow")) {
    const next = structuredClone(source);
    for (const { path, value } of moved([joint], 7, 4)) {
      let target = next as never as Record<string | number, never>;
      for (const key of path.slice(0, -1)) target = target[key];
      target[path.at(-1)!] = value as never;
    }
    const same = (j: Joint) => j.part === joint.part && j.kind === joint.kind && j.point === joint.point;
    near(open(next, "smile").find(same)!.at, [joint.at[0] + 7, joint.at[1] + 4]);
  }
});

test("a part that turns around its middle can be given a pivot once it is selected", () => {
  assert.ok(!open(figure()).some((j) => j.part === "smile"));
  assert.deepEqual(open(figure(), "smile").find((j) => j.part === "smile")!.path, ["parts", 4, "pivot"]);
});

test("a hip takes every line of the leg along, and a wrist the hand", () => {
  const { text, source, doc } = example("fox");
  const all = joints(source!, new Player(still(doc!)));
  const hip = all.find((j) => j.part === "legL" && j.kind === "from")!;
  assert.deepEqual(together(hip, all).map((j) => j.part), ["legLLine", "legL"]);
  const end = all.findLast((j) => j.part === "armL" && j.kind === "hose")!;
  assert.deepEqual(together(end, all).map((j) => j.part), ["armL", "handL"]);

  const edits = moved(together(end, all), 10, -20);
  const after = load(edits.reduce((t, { path, value }) => edit(t, path, value), text));
  assert.ok(after.doc, JSON.stringify(after.problems));
  assert.equal(after.text.split("\n").filter((l, i) => l !== text.split("\n")[i]).length, 2);
  const rest = joints(after.source!, new Player(still(after.doc!)));
  near(rest.findLast((j) => j.part === "armL" && j.kind === "hose")!.at, [end.at[0] + 10, end.at[1] - 20]);
});

test("a knee turns the other way for every line of the leg", () => {
  assert.deepEqual(flipped(example("fox").source!, "legR").map((e) => e.value), [-1, -1]);
});

test("a character that is being changed goes on with what it was doing", () => {
  const player = new Player(built(figure()));
  player.fire("cheer");
  for (let i = 0; i < 60; i++) player.step();
  const wider = figure();
  wider.parts.find((p) => p.id === "head")!.pivot = [100, 84];
  const next = resume(built(wider), player);
  assert.deepEqual([next.states, next.ticks], [["cheer"], 60]);
  const same = resume(built(figure()), player);
  const again = new Player(built(figure()));
  again.fire("cheer");
  for (let i = 0; i < 90; i++) again.step();
  for (let i = 0; i < 30; i++) same.step();
  assert.deepEqual([...same.world], [...again.world]);

  const other = figure({ inputs: { cheer: "trigger", happy: false } });
  assert.deepEqual(resume(built(other), player).states, ["idle"]);
});

test("a joint that is off is pointed out, and takes its place from the other side", () => {
  const { source, doc } = example("fox");
  const see = () => joints(source!, new Player(still(load(JSON.stringify(source)).doc!)));
  assert.deepEqual(uneven(joints(source!, new Player(still(doc!))), 1100), []);
  const arm = source!.parts.find((p) => p.id === "armL")!;
  const right = arm.hose!.path;
  arm.hose!.path = "M490 1200C460 1205 333.6 1138.6 312.1 1203.1";
  source!.parts.find((p) => p.id === "head")!.pivot![0] += 150;
  assert.deepEqual(uneven(see(), 1100), ["head", "armL", "armR"]);
  for (const { path, value } of matched(source!, see(), "armL")) if (path[2] === "hose") arm.hose!.path = value as string;
  near(arm.hose!.path.match(/[\d.]+/g)!.map(Number).map((v, i) => (Math.abs(v - Number(right.match(/[\d.]+/g)![i])) < 6 ? 0 : 1)), [0, 0, 0, 0, 0, 0, 0, 0]);
});
