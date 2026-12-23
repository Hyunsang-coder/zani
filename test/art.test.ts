import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkArt } from "../src/art.ts";
import type { Kind } from "../src/art.ts";
import { load } from "../src/file.ts";
import { importSvg } from "../src/import-svg.ts";
import { bear } from "./helpers.ts";

const advice = (svg: string, kind?: Kind | "scene") => {
  const { doc, source } = load(importSvg(svg, "art").source);
  return checkArt(doc!, source!, kind);
};
const change = (from: string, to: string) => {
  assert.ok(bear.includes(from));
  return bear.replaceAll(from, to);
};

test("a well prepared drawing passes", () => {
  assert.deepEqual(advice(bear, "biped"), []);
});

test("shapes that can't move separately are pointed out", () => {
  const legs = `<svg viewBox="0 0 100 100"><path id="legs" d="M20 50H40V90H20ZM60 50H80V90H60Z"/><path id="ring" fill-rule="evenodd" d="M30 5H70V45H30ZM40 15H60V35H40Z"/></svg>`;
  assert.deepEqual(advice(legs).map((a) => /: (.*?)\. Split/.exec(a)?.[1]), ["legs (2 pieces)"], "a hole is not a second piece");
  assert.match(advice(change('id="armL"', 'id="Group 4"'), "biped").join(), /No part is called armL \(needed for waving and cheering\)/);
});

test("names made up by the drawing tool are counted", () => {
  assert.match(advice(change('id="torso"', 'id="Vector 12"')).join(), /1 of 14 shapes have no real name: Vector-12/);
});

test("a limb that stops at the edge of the body leaves a gap", () => {
  const cut = change("M160 262C136 262 110 290 98 330L128 340C140 310 170 290 160 262Z", "M128 292C116 300 104 312 98 330L124 340C126 334 127 326 127 320Z");
  assert.match(advice(cut, "biped").join(), /^armL hardly reaches under or over torso/);
});

test("arms in front of the body with a line across the shoulder are pointed out", () => {
  const torso = /<path id="torso"[^>]*\/>\n/.exec(bear)![0];
  assert.match(advice(bear.replace(torso, "").replace('<g id="armL">', `${torso}<g id="armL">`), "biped").join(), /^The arms are drawn over the body/);
  const mia = readFileSync(new URL("../examples/mia/mia.svg", import.meta.url), "utf8");
  assert.doesNotMatch(advice(mia, "biped").join(), /The arms are drawn over/, "nothing crosses a shoulder that is left open");
});

test("left and right are as the viewer sees them", () => {
  assert.match(advice(bear.replace(/arm([LR])/g, (_, side) => (side === "L" ? "armR" : "armL")), "biped").join("\n"), /armL is on the right of the picture/);
});

test("a jump needs room, and reactions need faces", () => {
  assert.match(advice(change('viewBox="0 0 400 720"', 'viewBox="0 240 400 480"'), "biped").join(), /little room for a jump: 12%/);
  assert.match(advice(change('id="shocked"', 'id="mouth3"'), "biped").join(), /^No face for shocked\./);
});

test("hidden layers are kept, out of sight, and can be used as looks", () => {
  const { source, warnings } = importSvg(bear, "art");
  assert.match(warnings.join(), /hidden in the SVG, so kept with opacity 0: happy, shocked, sad/);
  const { doc } = load(source.replace('"motions": {}', '"looks": { "face": { "calm": ["calm"], "happy": ["happy"] } }, "motions": { "smile": { "look": { "face": "happy" }, "beats": [{ "do": "hold" }] } }'));
  const happy = doc!.slots.findIndex((s) => doc!.parts[s.part].id === "happy" && s.prop === 5);
  assert.equal(doc!.motions[0].tracks.find((t) => t.slot === happy)!.keys[0].v, 1);
});

test("shapes in a named group don't need a name of their own", () => {
  const nameless = (id: string) => advice(`<svg viewBox="0 0 100 100"><g id="${id}"><path d="M0 0H9V9Z"/><path d="M20 0H29V9Z"/></g></svg>`);
  assert.deepEqual(nameless("cup"), []);
  assert.match(nameless("Group 7").join(), /2 of 2 shapes have no real name: Group-7-1, Group-7-2/);
});

const courier = readFileSync(new URL("../examples/courier/courier.svg", import.meta.url), "utf8");

test("a character from the side has a near and a far side", () => {
  assert.deepEqual(advice(courier, "side").filter((a) => !a.includes("room for a jump")), []);
  assert.match(advice(courier.replace('id="farLeg"', 'id="Group 4"'), "side").join(), /No part is called farLeg/);
});

test("a scene's layers have to reach past the picture", () => {
  const scene = (hill: string) => `<svg viewBox="0 0 200 100"><rect id="sky" width="200" height="100" fill="#cde"/><path id="hill" d="${hill}" fill="#7a5"/></svg>`;
  assert.match(advice(scene("M0 60H200V100H0Z"), "scene").join(), /hill/);
  assert.doesNotMatch(advice(scene("M-30 60H230V120H-30Z"), "scene").join(), /hill/);
});

test("a traced picture is one to draw again, not one to name", () => {
  const pieces = Array.from({ length: 120 }, (_, i) => `<path d="M${i} 0h5v5Z" fill="#345"/>`).join("");
  const found = advice(`<svg viewBox="0 0 200 100">${pieces}</svg>`);
  assert.equal(found.length, 1);
  assert.match(found[0], /120 of 120 shapes have no name, so this is a picture that was traced/);
});

test("an animal on four legs needs all of them, and faces right", () => {
  const [dog, hound] = ["../examples/biscuit/biscuit.svg", "drawings/hound.svg"].map((file) => readFileSync(new URL(file, import.meta.url), "utf8"));
  assert.deepEqual([advice(dog, "quadruped"), advice(hound, "quadruped")], [[], []]);
  const [one] = advice(dog.replace('id="hindFarPaw"', 'id="toes"').replace('id="tail"', 'id="rope"'), "quadruped");
  assert.match(one, /No part is called hindFarPaw \(needed for paws that stay on the ground\), tail \(needed for wagging\)/);
  assert.match(advice(dog.replace(/(<svg[^>]*>)([^]*)<\/svg>/, `$1<g transform="matrix(-1 0 0 1 1000 0)">$2</g></svg>`), "quadruped").join(), /^It faces left/);
});
