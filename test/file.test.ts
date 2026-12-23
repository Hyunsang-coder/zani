import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { adopt, edit, load } from "../src/file.ts";
import { importSvg } from "../src/import-svg.ts";
import { redraw } from "../src/redraw.ts";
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

test("a color with its own transparency, and a line that is only a way to go", () => {
  const { source, warnings } = importSvg(`<svg viewBox="0 0 100 100"><path id="routeBoat" d="M10 10H90" stroke="#112233" fill="none"/><path id="shade" d="M0 0H9V9Z" fill="#11223380"/></svg>`, "art");
  const { doc } = load(source);
  assert.deepEqual(doc!.parts.map((p) => p.opacity ?? 1), [0, 1]);
  assert.deepEqual(doc!.parts[1].fill, { color: "#11223380" });
  assert.match(warnings.join(), /"route": \{"along": "routeBoat"\}/);
});

test("a new version of the drawing goes into a file that is rigged already", () => {
  const first = `<svg viewBox="0 0 100 100"><g id="cup"><path id="bowl" d="M10 10H50V50Z" fill="#112233"/><path id="rim" d="M10 10H50V14Z" fill="#445566"/></g><path id="old" d="M0 0H5V5Z"/></svg>`;
  const rigged = importSvg(first, "art").source
    .replace(/\{ "id": "cup"[^}]*\}/, `// Turns at the foot.\n    { "id": "cup", "pivot": [30, 60] }`)
    .replace('"motions": {}', '"motions": { "tip": { "beats": [{ "pose": { "cup.rotate": 20 } }] } }');
  const second = first.replace("#112233", "#aa0000").replace(`<path id="rim"`, `<path id="tea" d="M12 12H48V20Z"/><path id="rim"`).replace(/<path id="old".*?\/>/, "");
  const { text, notes } = redraw(rigged, load(rigged).source!, importSvg(second, "art").parts);
  const { source, problems } = load(text);
  assert.deepEqual(problems, []);
  assert.deepEqual(source!.parts.map((p) => p.id), ["cup", "bowl", "tea", "rim", "old"], "what is new lies where it was drawn");
  assert.deepEqual([source!.parts[0].pivot, source!.parts[1].fill, source!.parts[2].parent], [[30, 60], "#aa0000", "cup"]);
  assert.ok(text.includes("// Turns at the foot.") && source!.motions!.tip);
  assert.match(notes.join("\n"), /redrawn: bowl\nnew: tea\..*\nnot in the drawing: old\./);
  const turned = redraw(text, source!, importSvg(second.replace(/(<path id="tea".*?\/>)(<path id="rim".*?\/>)/, "$2$1"), "art").parts);
  assert.match(turned.notes.join("\n"), /keeps its own order: (tea|rim)\. Move/);
  const again = redraw(text, source!, importSvg(second, "art").parts);
  assert.equal(again.text, text);
});

test("a part that the file draws its own way takes the new colors", () => {
  const svg = (sleeve: string, leg: string) => importSvg(`<svg viewBox="0 0 100 100"><path id="sleeve" d="M10 10H20V40H10Z" fill="${sleeve}"/><path id="leg" d="M40 50H50V90H40Z" fill="${leg}"/></svg>`, "art").parts;
  const file = `{ "format": 1, "name": "Kid", "size": [100, 100], "colors": { "red": "#aa0000" }, "parts": [{ "id": "arm", "hose": { "path": "M15 10V60" } }, { "id": "sleeve", "shape": { "along": "arm", "span": [0, 0.6], "width": 10 }, "fill": "$red" }, { "id": "foot", "pivot": [45, 90] }, { "id": "leg", "limb": { "from": [45, 50], "to": "foot" }, "stroke": { "color": "#0000aa", "width": 10 } }], "motions": {} }`;
  assert.equal(redraw(file, load(file).source!, svg("#aa0000", "#0000aa")).text, file);
  const { text, notes } = redraw(file, load(file).source!, svg("#00aa00", "#333333"));
  const [, sleeve, , leg] = load(text).source!.parts;
  assert.deepEqual([sleeve.fill, leg.stroke!.color, leg.fill], ["#00aa00", "#333333", undefined]);
  assert.match(notes.join("\n"), /took no more than the new colors, .*: sleeve, leg/);
});

test("a drawing finds its part again after that was made to repeat", () => {
  const file = `{ "format": 1, "name": "Row", "size": [100, 100], "parts": [{ "id": "house#", "repeat": { "times": 3, "by": [30, 0] } }, { "id": "wall#", "parent": "house#", "shape": "M0 0L20 0L20 20Z", "fill": "#000000" }], "motions": {} }`;
  const { text, notes } = redraw(file, load(file).source!, importSvg(`<svg viewBox="0 0 100 100"><g id="house"><path id="wall" d="M0 0L20 0L20 20Z" fill="#ff0000"/><path id="door" d="M5 5H9V9Z"/></g></svg>`, "art").parts);
  assert.match(notes.join("\n"), /redrawn: wall#\nnew: door/);
  assert.equal(load(text).source!.parts.find((p) => p.id === "door")!.parent, "house#");
});

test("a group that rigging took apart stays apart", () => {
  const svg = `<svg viewBox="0 0 100 100"><g id="cup"><path id="bowl" d="M10 10H50V50Z"/></g></svg>`;
  const loose = `{ "format": 1, "name": "Cup", "size": [100, 100], "parts": [{ "id": "bowl", "shape": "M10 10L50 10L50 50Z", "fill": "#000000" }], "motions": {} }`;
  const { text } = redraw(loose, load(loose).source!, importSvg(svg.replace("</g>", `<path id="rim" d="M10 10H50V14Z"/></g>`), "art").parts);
  assert.deepEqual(load(text).source!.parts.map(({ id, parent }) => [id, parent]), [["bowl", undefined], ["rim", undefined]]);
});
