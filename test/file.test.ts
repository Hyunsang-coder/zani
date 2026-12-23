import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { adopt, edit, load } from "../src/file.ts";
import { importSvg } from "../src/import-svg.ts";
import { gamiText } from "./helpers.ts";

test("problems carry line numbers", () => {
  const broken = gamiText.replace('"do": "squash"', '"do": "sqush"');
  const line = broken.split("\n").findIndex((l) => l.includes("sqush")) + 1;
  const [problem] = load(broken).problems;
  assert.equal(problem.line, line);
  assert.match(problem.message, /Did you mean "squash"/);
  assert.match(load('{"format": 1,\n "name" }').problems[0].message, /not valid JSON/);
});

test("an edit changes one value and nothing else", () => {
  const edited = edit(gamiText, ["motions", "hop", "beats", 1, "height"], 120);
  const changed = edited.split("\n").filter((l, i) => l !== gamiText.split("\n")[i]);
  assert.deepEqual(changed.map((l) => l.trim()), ['"height": 120,']);
  const added = edit(edit(gamiText, ["parts", 1, "offset"], [4, 0]), ["motions", "hop", "beats", 1, "ease"], "out").split("\n");
  const before = gamiText.split("\n");
  assert.equal(added.length, before.length + 1, "a new field takes no more than its own line");
  assert.ok(added.includes('    { "id": "root", "pivot": [200, 408], "offset": [4,0] },'));
  assert.ok(added.includes('          "ease": "out"'));
  assert.equal(load(edit(gamiText, ["parts", 1, "offset"], [4, 0])).source!.parts[1].offset![0], 4);
});

test("a borrowed motion copied into the file moves the character just as before", () => {
  const text = readFileSync(new URL("../examples/fox/fox.motion.json", import.meta.url), "utf8");
  const once = adopt(load(text), "wave");
  const twice = adopt(load(once), "cheer");
  assert.ok(twice.startsWith(text.slice(0, text.lastIndexOf("]"))), "what was there stays as it was written");
  assert.match(twice, /\n    "cheer": \{\n      "look": \{ "face": "happy" \},/);
  const [before, after] = [load(text), load(twice)];
  assert.deepEqual(after.problems, []);
  assert.deepEqual(Object.keys(after.source!.motions!), ["wave", "cheer"]);
  const values = (l: typeof before, id: string) => Object.fromEntries(l.doc!.motions.find((m) => m.id === id)!.tracks.map((t) => {
    const { part, prop } = l.doc!.slots[t.slot];
    return [`${l.doc!.parts[part].id} ${prop}`, t.keys.map((k) => k.v)];
  }));
  for (const id of ["wave", "cheer"]) {
    const [was, is] = [values(before, id), values(after, id)];
    for (const [slot, keys] of Object.entries(was)) keys.forEach((v, k) => assert.ok(Math.abs(v - is[slot][k]) < 0.05, `${id} ${slot}: ${v} became ${is[slot][k]}`));
  }
  assert.throws(() => adopt(load(once), "wave"), /already has its own/);
});

test("SVG import keeps names, nesting, transforms and gradients", () => {
  const { source, warnings } = importSvg(
    `<svg viewBox="10 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="100%" stop-color="red"/></linearGradient></defs>
      <g id="arm left" transform="translate(10 20)" fill="#abc" opacity="0.5">
        <rect x="0" y="0" width="20" height="10"/>
        <circle cx="30" cy="5" r="5" fill="url(#g)" stroke="black" stroke-width="2" stroke-dasharray="3" transform="scale(2)"/>
      </g>
      <text>hi</text>
    </svg>`, "art");
  const { doc, problems, source: parsed } = load(source);
  assert.deepEqual(problems, []);
  assert.deepEqual(doc!.parts.map((p) => p.id), ["arm-left", "arm-left-1", "arm-left-2"], "shapes without a name take their group's");
  const [group, rect, circle] = parsed!.parts;
  assert.equal(group.opacity, 0.5);
  assert.deepEqual([rect.parent, rect.fill, rect.shape], ["arm-left", "#aabbcc", "M0 20L20 20L20 30L0 30Z"]);
  assert.equal(circle.stroke!.width, 4);
  assert.deepEqual(circle.stroke!.dash, [6, 6]);
  assert.deepEqual({ ...(circle.fill as { linear: object }).linear }, { from: [50, 20], to: [50, 40] });
  assert.match(warnings.join(), /<text> is not supported/);
});
