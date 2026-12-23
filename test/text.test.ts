import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { draw, textBox } from "../src/canvas.ts";
import { checkMotion } from "../src/checks.ts";
import { compile } from "../src/compile.ts";
import { bounds } from "../src/path.ts";
import { Player, solo } from "../src/player.ts";
import type { Source, SourcePart } from "../src/source.ts";
import { pieces, wrap } from "../src/wrap.ts";
import { built } from "./helpers.ts";

const sign = (part: Partial<SourcePart>, extra: Partial<Source> = {}): Source => ({
  format: 1, name: "Sign", size: [200, 100],
  parts: [{ id: "board", shape: { rect: [10, 10, 180, 80] }, fill: "#ffffff" }, { id: "sign", fill: "#000000", ...part }], ...extra,
});
const words = (value: string, more = {}) => ({ text: { value, at: [100, 50] as [number, number], size: 40, ...more } });
const says = (player: Player) => player.words(1);
const until = (player: Player, tick: number) => { while (player.ticks < tick) player.step(); };

/** Where the dark pixels are. */
function ink(source: Source) {
  const ctx = createCanvas(200, 100).getContext("2d") as unknown as CanvasRenderingContext2D;
  const player = new Player(built(source));
  draw(ctx, player);
  const { data } = ctx.getImageData(0, 0, 200, 100);
  const dark = Array.from({ length: 200 * 100 }, (_, k) => k).filter((k) => data[k * 4 + 3] > 128 && data[k * 4] < 128);
  return { seen: bounds([dark.flatMap((k, n) => (n ? [k % 200, Math.floor(k / 200), k % 200, Math.floor(k / 200), k % 200, Math.floor(k / 200)] : [k % 200, Math.floor(k / 200)]))]), box: bounds(textBox(ctx, player, 1)) };
}

test("a text sits around its point, and shrinks to its width", () => {
  const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} should be ${b}`);
  const { seen, box } = ink(sign(words("HHHH")));
  near((seen.minX + seen.maxX) / 2, 100, 1);
  near((seen.minY + seen.maxY) / 2, 50, 1);
  for (const side of ["minX", "minY", "maxX", "maxY"] as const) near(box[side], seen[side], 5);
  near(ink(sign(words("HHHH", { align: "left" }))).seen.minX, 100, 5);
  near(ink(sign(words("HHHH", { align: "right" }))).seen.maxX, 100, 5);
  const narrow = ink(sign(words("HHHH", { width: 50 })));
  near(narrow.box.maxX - narrow.box.minX, 50, 0.01);
  near((narrow.seen.minY + narrow.seen.maxY) / 2, 50, 1);
});

test("a text shows words and numbers from the app, and counts by itself", () => {
  const player = new Player(built(sign(words("{who}: {number} of {all}"), {
    inputs: { who: "You", all: 80, go: "trigger" },
    motions: { count: { beats: [{ pose: { "sign.number": 50 }, for: 0.5, ease: "linear" }, { do: "settle" }] } },
    layers: { main: { start: "rest", states: { rest: { on: { go: "count" } }, count: { motion: "count" } } } },
  })), { who: "Mina" });
  assert.equal(says(player), "Mina: 0 of 80");
  player.fire("go");
  player.set("all", 60);
  until(player, 30);
  assert.equal(says(player), "Mina: 25 of 60");
  player.set("who", "Jun");
  until(player, 200);
  assert.equal(says(player), "Jun: 50 of 60", "settling doesn't count back");
});

test("a motion on its own still shows the number the app set", () => {
  const doc = built(sign(words("{number}"), { inputs: { n: 1 }, motions: { still: { beats: [{ do: "hold" }] } }, drives: [{ input: "n", move: "sign.number", from: [0, 1], to: [0, 70] }] }));
  assert.equal(says(new Player(solo(doc, 0))), "70");
});

/** The Swift tests ask for the same rows. */
test("long words go on to the next line, as evenly as they fit", () => {
  const cases: [string, number, number, string[]][] = [
  ["Herzlichen Glückwunsch zum Quiz", 20, 2, ["Herzlichen", "Glückwunsch zum Quiz"]],
  ["Herzlichen Glückwunsch zum Quiz", 12, 3, ["Herzlichen", "Glückwunsch", "zum Quiz"]],
  ["단어 시험을 모두 끝냈어요", 8, 2, ["단어 시험을", "모두 끝냈어요"]],
  ["単語テスト、よくできました。", 8, 2, ["単語テスト、よ", "くできました。"]],
  ["Glückwunsch", 5, 2, ["Glückwunsch"]],
  ["one  two ", 5, 2, ["one", "two"]],
  ["Straßenbahn-Imbiss", 14, 2, ["Straßenbahn-", "Imbiss"]],
  ["10-20 Uhr", 6, 2, ["10-20", "Uhr"]],
];
  for (const [text, room, lines, rows] of cases) assert.deepEqual(wrap(text, room, lines, (t) => [...t].length).rows, rows, text);
  assert.deepEqual(pieces("「単語」 ok"), ["「単", "語」 ", "ok"]);
  const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} should be ${b}`);
  const { seen, box } = ink(sign({ text: { value: "HHHH HHHH", at: [100, 50], size: 20, width: 80, lines: 2 } }));
  near((seen.minY + seen.maxY) / 2, 50, 1);
  near(seen.maxY - seen.minY, 25 + 14, 2);
  near(box.maxY - box.minY, seen.maxY - seen.minY, 2);
  near((seen.minX + seen.maxX) / 2, 100, 1);
  for (const [valign, middle] of [["top", 62.5], ["bottom", 37.5]] as const) {
    const { seen, box } = ink(sign({ text: { value: "HHHH HHHH", at: [100, 50], size: 20, width: 80, lines: 2, valign } }));
    near((seen.minY + seen.maxY) / 2, middle, 1);
    near((box.minY + box.maxY) / 2, middle, 1);
  }
});

test("a count can stop at 99+, and a badge on its way out keeps its number", () => {
  const player = new Player(built(sign(words("{unread}", { max: 99, zero: false }), { inputs: { unread: 0 } })));
  const show = (value: number) => { player.set("unread", value); return says(player); };
  assert.deepEqual([says(player), show(5), show(0), show(99), show(100), show(0)], ["0", "5", "5", "99", "99+", "99+"]);
});

test("numbers are rounded and never minus zero", () => {
  const at = (value: number, decimals: number) => says(new Player(built(sign(words("{n}", { decimals }), { inputs: { n: 0 } })), { n: value }));
  assert.deepEqual([at(2.5, 0), at(-0.2, 0), at(12.345, 1), at(7, 2)], ["3", "0", "12.3", "7.00"].map((v) => v.replace(".", (1.5).toLocaleString().charAt(1))));
});

test("taps go through a text", () => {
  const player = new Player(built(sign(words("HHHH"), { inputs: { on: false }, taps: { board: "on" } })));
  assert.ok(player.tap(100, 50));
  assert.equal(player.get("on"), 1);
});

test("mistakes with texts are explained", () => {
  const cases: [Source, RegExp][] = [
    [sign(words("{whom}", {}), { inputs: { who: "You" } }), /no input called "whom"\. Did you mean "who"\?/],
    [sign(words("{go}"), { inputs: { go: "trigger" } }), /"go" is a trigger, and a text can only show/],
    [sign({ ...words("Hi"), shape: "M0 0L9 9" }), /can't have a "shape"/],
    [sign({ ...words("Hi"), fill: undefined }), /needs one color/],
    [sign(words("Hi", { size: 0 })), /text\.size: must be a number above 0/],
    [sign(words("Hi"), { motions: { a: { beats: [{ pose: { "sign.number": 5 } }] } } }), /"sign" shows no number/],
    [sign(words("Hi"), { inputs: { on: false }, taps: { sign: "on" } }), /lets taps through/],
    [sign(words("Hi", { lines: 2 })), /lines: need a "width"/],
    [sign(words("Hi", { valign: "center" as "top" })), /valign: must be "top"/],
    [sign(words("{number}", { zero: false })), /zero: is for inputs/],
    [sign(words("{number}")), /\{number\} stays 0/],
    [sign(words("Hi"), { inputs: { poke: "Trigger" } }), /is words that no text shows.*write "trigger"/],
    [sign(words("{hey}"), { inputs: { hey: "Hey" }, taps: { board: "hey" } }), /"hey" is words for a text to show/],
  ];
  for (const [source, expected] of cases) assert.match(compile(source).problems.map((p) => `${p.path.join(".")}: ${p.message}`).join("\n"), expected);
});

test("a text that runs off the canvas is reported", () => {
  const still = { motions: { still: { beats: [{ do: "hold" as const }] } } };
  assert.match(checkMotion(built(sign(words("Much too long for this"), still))).map((p) => p.message).join(), /"sign" goes \d+ units past the left edge.*Give the text a "width"/);
  assert.deepEqual(checkMotion(built(sign(words("Much too long for this", { width: 180 }), still))), []);
});
