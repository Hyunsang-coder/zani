import assert from "node:assert/strict";
import { test } from "node:test";
import { checkArt } from "../src/art.ts";
import type { Kind } from "../src/art.ts";
import { load } from "../src/file.ts";
import { importSvg } from "../src/import-svg.ts";

/** Cut and named the way skill/art.md asks for. */
const bear = `<svg viewBox="0 0 400 720" xmlns="http://www.w3.org/2000/svg">
<g transform="translate(0 240)" stroke="#3B2417" stroke-width="5" fill="#8A5A3C">
<g id="legL"><path id="shinL" d="M150 340H186V430H150Z"/><path id="footL" d="M150 405H186V430C186 440 178 446 168 446H140C132 446 128 440 131 433C134 426 142 422 150 420Z"/></g>
<g id="legR"><path id="shinR" d="M214 340H250V430H214Z"/><path id="footR" d="M214 405H250V420C258 422 266 426 269 433C272 440 268 446 260 446H232C222 446 214 440 214 430Z"/></g>
<g id="armL"><path id="sleeveL" d="M160 262C136 262 110 290 98 330L128 340C140 310 170 290 160 262Z"/><circle id="handL" cx="112" cy="340" r="18"/></g>
<g id="armR"><path id="sleeveR" d="M240 262C264 262 290 290 302 330L272 340C260 310 230 290 240 262Z"/><circle id="handR" cx="288" cy="340" r="18"/></g>
<path id="torso" d="M200 244C246 244 272 280 274 330C276 372 250 398 200 398C150 398 124 372 126 330C128 280 154 244 200 244Z"/>
<g id="head"><path id="skull" d="M200 48C266 48 308 92 308 150C308 214 262 256 200 256C138 256 92 214 92 150C92 92 134 48 200 48Z"/>
<path id="calm" d="M182 210C188 220 212 220 218 210" fill="none"/><path id="happy" d="M180 205H220C216 230 184 230 180 205Z" display="none"/><path id="shocked" d="M190 205H210V230H190Z" display="none"/><path id="sad" d="M182 220C188 210 212 210 218 220" fill="none" display="none"/></g>
</g></svg>`;

const advice = (svg: string, kind?: Kind) => {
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

test("arms in front of the body are pointed out", () => {
  const torso = /<path id="torso"[^>]*\/>\n/.exec(bear)![0];
  assert.match(advice(bear.replace(torso, "").replace('<g id="armL">', `${torso}<g id="armL">`), "biped").join(), /^The arms are drawn over the body/);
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
