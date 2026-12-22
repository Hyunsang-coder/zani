import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Kind } from "../src/art.ts";
import { load } from "../src/file.ts";
import { importSvg } from "../src/import-svg.ts";
import { bounds } from "../src/path.ts";
import { Player } from "../src/player.ts";
import { rigArt } from "../src/rig.ts";
import { bear } from "./helpers.ts";

const fox = readFileSync(new URL("../examples/fox/fox.svg", import.meta.url), "utf8");

const rig = (svg: string, kind: Kind = "biped") => {
  const art = load(importSvg(svg, "art").source);
  const made = rigArt(art.source!, art.doc!, kind);
  return { ...made, art: art.doc!, ...load(made.source, true) };
};

for (const [name, svg] of [["bear", bear], ["fox", fox]]) {
  test(`a named drawing of a ${name} can make every borrowed move at once`, () => {
    const { doc, problems } = rig(svg);
    assert.deepEqual(problems, []);
    assert.deepEqual(["idle", "wave", "cheer", "flip", "dance", "cry"].filter((id) => !doc!.motions.some((m) => m.id === id)), []);
  });

  test(`rigging leaves the ${name} looking as it was drawn`, () => {
    const { doc, art, source } = rig(svg);
    const [before, after] = [new Player(art), new Player({ ...doc!, layers: [], drives: [] })];
    const [x, y] = source!.parts[0].offset ?? [0, 0];
    let compared = 0;
    art.parts.forEach((part, i) => {
      const k = doc!.parts.findIndex((p) => p.id === part.id);
      if (!part.paths || !doc!.parts[k]?.paths || /^leg/.test(part.id)) return;
      // Shapes that bend are cut into shorter curves, so compare the boxes round them.
      const [a, b] = [bounds(before.outline(i)), bounds(after.outline(k))];
      for (const [was, is] of [[a.minX + x, b.minX], [a.maxX + x, b.maxX], [a.minY + y, b.minY], [a.maxY + y, b.maxY]]) assert.ok(Math.abs(was - is) < 1, `${part.id} moved from ${was} to ${is}`);
      compared++;
    });
    assert.ok(compared > 10);
  });
}

test("what the names say decides how each piece moves", () => {
  const { source } = rig(fox);
  const part = (id: string) => source!.parts.find((p) => p.id === id)!;
  assert.equal(part("tail").hose!.joints, 8);
  assert.deepEqual(part("tail-1").bones, ["tail"]);
  assert.equal(part("handL").parent, "armL");
  assert.equal(part("legL").limb!.to, "footL");
  assert.equal(part("lids").parent, "calm");
  assert.deepEqual(source!.rig!.eyes, ["calm-1", "calm-2"]);
  assert.deepEqual(source!.looks!.face.scared, ["shocked"]);
});

test("a piece without a usual name moves with what it covers, and that is said", () => {
  const { notes, source } = rig(bear.replace("</g></svg>", `<circle id="medal" cx="200" cy="300" r="12"/></g></svg>`));
  assert.ok(notes.some((n) => n.includes(`"medal" has no usual name. It moves with torso`)));
  assert.deepEqual(source!.parts.find((p) => p.id === "medal")!.bones, ["hips", "chest"]);
});

test("a drawing that can't be rigged says why", () => {
  assert.throws(() => rig(bear.replace(`id="torso"`, `id="blob"`)), /no part called torso/);
  const { doc, source } = rig(bear);
  assert.throws(() => rigArt(source!, doc!, "biped"), /rigged already/);
  const art = load(importSvg(bear, "art").source);
  assert.throws(() => rigArt({ ...art.source!, motions: { hop: { beats: [{ do: "jump" }] } } }, art.doc!, "biped"), /already has motions/);
});
