import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { draw } from "../src/canvas.ts";
import { compile } from "../src/compile.ts";
import type { Doc } from "../src/doc.ts";
import { load } from "../src/file.ts";
import { bounds } from "../src/path.ts";
import { Player, TICK, ease, solo } from "../src/player.ts";
import type { Source, SourceCondition } from "../src/source.ts";
import { EASES } from "../src/verbs.ts";
import { box, built, gamiText } from "./helpers.ts";
import { rewound, stages } from "./make-fixtures.ts";

const gami = () => load(gamiText).doc!;
const index = (id: string) => gami().parts.findIndex((p) => p.id === id);
const run = (player: Player, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK); i++) player.step();
};

test("eases start at 0 and end at 1", () => {
  for (const [name, e] of Object.entries({ ...EASES, spring: [9.42, 5] })) {
    assert.ok(Math.abs(ease(e, 0)) < 1e-6, name);
    assert.ok(Math.abs(ease(e, 1) - 1) < 1e-6, name);
  }
  assert.ok(Math.abs(ease(EASES.fall, 0.5) - 0.25) < 1e-6);
});

test("frame rate doesn't change the result", () => {
  const [a, b] = [new Player(gami()), new Player(gami())];
  for (const p of [a, b]) p.fire("poke");
  for (let i = 0; i < 60; i++) a.advance(1 / 60);
  for (let i = 0; i < 24; i++) b.advance(1 / 24);
  assert.equal(a.ticks, b.ticks);
  assert.deepEqual(a.world, b.world);
});

test("tapping the body hops, tapping a leaf ruffles, tapping nothing does nothing", () => {
  const player = new Player(gami());
  assert.equal(player.tap(5, 5), false);
  assert.equal(player.tap(200, 235), true);
  player.step();
  assert.equal(player.states[0], "hop");
  run(player, 2);
  assert.equal(player.states[0], "idle");
  player.tap(176, 185);
  player.step();
  assert.equal(player.states[0], "ruffle");
});

test("a line can be tapped, and a clipped part only where it shows", () => {
  const player = new Player(built(box({
    parts: [
      { id: "page", shape: { rect: [0, 0, 200, 200] }, fill: "#ffffff" },
      { id: "window", shape: { ellipse: [50, 50, 20, 20] }, fill: "#336699" },
      { id: "patch", clip: "window", shape: { rect: [0, 0, 200, 120] }, fill: "#ff9a62" },
      { id: "cord", shape: "M20 160L180 160", stroke: { color: "#5b392b", width: 12 } },
    ],
    rig: {},
  })));
  const at = (x: number, y: number) => player.doc.parts[player.partAt(x, y)].id;
  assert.deepEqual([at(50, 50), at(150, 50), at(100, 165), at(100, 170)], ["patch", "page", "cord", "page"]);
});

test("a tap flips a switch or sets a value, and the app hears about every one", () => {
  const source = box({
    parts: [
      { id: "lamp", shape: { ellipse: [20, 20, 10, 10] }, fill: "#c5cad6" },
      { id: "star", shape: { rect: [40, 10, 20, 20] }, fill: "#c5cad6" },
    ],
    rig: {},
    inputs: { on: false, stars: 0, poke: "trigger" },
    taps: { lamp: "on", star: { stars: 3, on: true } },
  });
  const player = new Player(built(source));
  const heard: string[] = [];
  player.onChange = (input, value) => heard.push(`${input} ${value}`);
  assert.ok(player.tap(20, 20));
  assert.ok(player.tap(20, 20));
  assert.ok(player.tap(50, 20));
  assert.ok(player.tap(50, 20));
  player.set("stars", 1);
  assert.deepEqual(heard, ["on 1", "on 0", "stars 3", "on 1", "stars 3", "on 1"], "also when it stays the same, but not what the app sets");
  assert.deepEqual(built({ ...source, taps: { star: { stars: 3, poke: true } } }).taps, [[1, "stars", 3], [1, "poke"]]);
  assert.throws(() => built({ ...source, taps: { star: "stars" } }), /"stars" is a number, so say which one: \{"stars": 1\}/);
  assert.throws(() => built({ ...source, taps: { star: { stars: true } } }), /must be a number/);
  assert.throws(() => built({ ...source, taps: { star: { poke: 1 } } }), /is a trigger and has no value/);
});

/** Three tabs, and a mark that wags its tail on its way to the chosen one. */
const tabs = (extra: Partial<Source> = {}) => box({
  parts: [
    { id: "mark", shape: { ellipse: [20, 20, 5, 5] }, fill: "#336699" },
    { id: "tail", parent: "mark", pivot: [20, 20], tip: [20, 40], shape: { rect: [19, 20, 2, 20] }, fill: "#336699", jiggle: { damping: 2, limit: 40 } },
    { id: "bar1", shape: { rect: [10, 60, 10, 40] }, pivot: [15, 100], fill: "#336699" },
    { id: "bar2", shape: { rect: [30, 60, 10, 40] }, pivot: [35, 100], fill: "#336699" },
  ],
  rig: {}, inputs: { tab: 1, day1: 0, day2: 0 },
  motions: { at1: { tracks: { "mark.x": [[0, 0]] } }, at2: { beats: [{ pose: { "mark.x": 40 }, for: 0.3, send: "two" }] }, at3: { tracks: { "mark.x": [[0, 80]] } } },
  layers: { main: { start: "at1", when: [1, 2, 3].map((is) => ({ input: "tab", is, to: `at${is}` })), states: { at1: { motion: "at1", fade: 0 }, at2: { motion: "at2" }, at3: { motion: "at3", fade: 0 } } } },
  drives: [{ input: "day#", move: "bar#.scaleY", from: [0, 1], to: [0, 1], smooth: 0.3 }],
  ...extra,
});

test("conditions beside the states work from all of them, and numbered parts can have an input each", () => {
  const doc = built(tabs());
  assert.deepEqual(doc.layers[0].states.map((s) => s.when.map((w) => w.to)), [[0, 1, 2], [0, 1, 2], [0, 1, 2]]);
  assert.deepEqual(doc.drives.map((d) => [d.input, doc.parts[doc.slots[d.slot].part].id]), [["day1", "bar1"], ["day2", "bar2"]]);
  assert.throws(() => built(tabs({ inputs: { tab: 1, day1: 0 } })), /no input called "day2"/);
  assert.throws(() => built(tabs({ drives: [{ input: "day#", move: "bar1.scaleY", from: [0, 1], to: [0, 1] }] })), /"move" needs a "#" too/);
});

/** A box that turns on and on, and may only be left when it is upright, beside a lamp that goes by what the box does. */
const turning = (extra: Partial<Source> = {}, when: object = { at: [0.25, 0.5] }, lamp: object = { input: "box.turn", is: true, to: "on" }) => box({
  inputs: { going: false }, taps: {},
  motions: { turn: { loop: true, beats: [{ do: "spin", part: "body", for: 0.5 }] }, on: { tracks: { "root.opacity": [[0, 0.5]] } } },
  layers: {
    lamp: { start: "off", when: [lamp as SourceCondition], states: { off: {}, on: { motion: "on", fade: 0, when: [{ input: "box.turn", is: false, to: "off" }] } } },
    box: { start: "still", states: { still: { when: [{ input: "going", is: true, to: "turn" }] }, turn: { motion: "turn", when: [{ input: "going", is: false, ...when, to: "still" }] } } },
  },
  ...extra,
});

test("a state can wait for a moment of its motion, and another layer can go by it in the same step", () => {
  const doc = built(turning());
  assert.deepEqual(doc.layers.map((l) => l.id), ["box", "lamp"], "what it goes by comes first");
  const player = new Player(doc);
  const until = (state: string) => { let n = 0; for (; player.states[0] !== state && n < 200; n++) player.step(); return n; };
  player.set("going", true);
  until("turn");
  assert.deepEqual(player.states, ["turn", "on"]);
  for (let t = 0; t < 70; t++) player.step();
  player.set("going", false);
  assert.equal(until("still"), 20, "a round and a half after it began");
  assert.deepEqual(player.states, ["still", "off"]);
  assert.deepEqual(new Player(built(turning({ layers: { ...turning().layers, box: { ...turning().layers!.box, start: "turn" } } })), { going: 0 }).states, ["still", "off"], "what it opens with has settled");
});

test("a moment to wait for, and a state to go by, have to be there", () => {
  const said = (...how: Parameters<typeof turning>) => compile(turning(...how)).problems.map((p) => p.message).join();
  assert.match(said({}, { at: -1 }), /must be seconds into the motion/);
  assert.match(said({}, { at: "footL" }), /"turn" neither walks nor runs/);
  assert.match(said({}, {}, { input: "bax.turn", is: true, to: "on" }), /no layer called "bax". Did you mean "box"/);
  assert.match(said({}, {}, { input: "box.turns", is: true, to: "on" }), /"box" has no state called "turns". Did you mean "turn"/);
  assert.match(said({}, {}, { input: "box.turn", rises: true, to: "on" }), /needs "is": true or false/);
  assert.match(said({}, {}, { input: "going", is: true, at: 0.2, to: "on" }), /needs a "motion"/);
  assert.match(said({ motions: { ...turning().motions, halt: { beats: [{ do: "stop", foot: "body" }] } }, rig: { root: "root", body: "body", feet: ["body"] } }), /"walk" is no motion that walks or runs/);
  assert.match(said({ motions: { ...turning().motions, off: { beats: [{ do: "start", before: "turn" }] } }, rig: { root: "root", body: "body", feet: ["body"] } }), /"turn" is no motion that walks or runs, so there is nothing to start/);
});

/** A bell that rings when its number goes up, and a badge that widens for two digits. */
const bell = (extra: Partial<Source> = {}) => box({
  inputs: { unread: 0 },
  motions: { ring: { beats: [{ do: "shake", part: "body" }] }, drop: { beats: [{ do: "hold", for: 0.1 }] }, wide: { tracks: { "root.scaleX": [[0, 1.5]] } }, gone: { tracks: { "root.scale": [[0, 0]] } } },
  layers: {
    bell: { start: "still", when: [{ input: "unread", rises: true, to: "ring" }, { input: "unread", falls: true, below: 5, to: "drop" }], states: { still: {}, ring: { motion: "ring", then: "still" }, drop: { motion: "drop", then: "still" } } },
    badge: { start: "none", when: [{ input: "unread", above: 9, below: 100, to: "wide" }, { input: "unread", above: 0, to: "round" }, { input: "unread", is: 0, to: "none" }], states: { none: { motion: "gone" }, round: {}, wide: { motion: "wide" } } },
  },
  ...extra,
});

test("a state can wait for a number to go up or down, or to be within a range", () => {
  const player = new Player(built(bell()));
  const after = (value: number, seconds = TICK) => { player.set("unread", value); run(player, seconds); return player.states.join(); };
  assert.equal(after(0), "still,none");
  assert.equal(after(3), "ring,round");
  assert.equal(after(3, 0.2), "ring,round");
  assert.equal(after(12, 0.4), "ring,wide", "another rise starts the ring over");
  assert.equal(after(12, 0.2), "still,wide");
  assert.equal(after(6), "still,round", "a fall that stays above 5 is quiet");
  assert.equal(after(2), "drop,round");
  assert.deepEqual(new Player(built(bell()), { unread: 12 }).states, ["still", "wide"], "opening with a number is not a rise");
});

test("of conditions that overlap, the first one decides, and keeps deciding", () => {
  const player = new Player(built(bell()), { unread: 12 });
  const seen = new Set<string>();
  for (let k = 0; k < 20; k++) { player.step(); seen.add(player.states[1]); }
  assert.deepEqual([...seen], ["wide"]);
});

test("conditions that could never hold are mistakes", () => {
  const when = (condition: object) => () => built(bell({ layers: { bell: { start: "still", when: [{ input: "unread", to: "still", ...condition }], states: { still: {} } } } }));
  assert.throws(when({}), /needs "is", "above", "below", "rises" or "falls"/);
  assert.throws(when({ above: "unread" }), /above: must be a number/);
  assert.throws(when({ is: "*" }), /must be a number, like "unread" itself/);
  assert.throws(when({ is: 3, above: 1 }), /already says which value/);
  assert.throws(when({ rises: true, falls: true }), /can't rise and fall at once/);
});

/** Three bars with a number on each, which the app sets, and a total. */
const chart = (extra: Partial<Source> = {}): Source => ({
  format: 1, name: "Chart", size: [200, 200], colors: { quiet: "#aab4d4", today: "#2747c9" },
  parts: [
    ...[1, 2, 3].flatMap((n) => [
      { id: `col${n}`, pivot: [40 * n, 180] as [number, number] },
      { id: `bar${n}`, parent: `col${n}`, pivot: [40 * n, 180] as [number, number], shape: { rect: [40 * n - 10, 80, 20, 100] }, fill: "$quiet" },
      { id: `num${n}`, parent: `col${n}`, text: { value: "{number}", at: [40 * n, 170] as [number, number], size: 12 }, fill: "$today" },
    ]),
    { id: "total", text: { value: "{number}", at: [100, 20], size: 16 }, fill: "$today" },
  ],
  inputs: { day1: 0, day2: 0, day3: 0, today: 0, show: "trigger" },
  motions: { away: { tracks: { "col#.driven": [[0, 0]], "total.driven": [[0, 0]] } }, intro: { beats: [{ do: "count", part: "col#", for: 0.5, stagger: 0.25 }, { do: "count", part: "total", at: 0, for: 1 }] } },
  layers: { main: { start: "away", on: { show: "intro" }, states: { away: { motion: "away" }, intro: { motion: "intro", fade: 0 } } } },
  drives: [
    { input: "day#", move: "bar#.scaleY", from: [0, 100], to: [0, 1], smooth: 0 },
    { input: "day#", move: "num#.number", from: [0, 100], to: [0, 100], smooth: 0 },
    { input: "day#", move: "total.number", from: [0, 100], to: [0, 100], smooth: 0 },
    { input: "today", is: "#", move: "bar#.fill", to: ["$quiet", "$today"], smooth: 0 },
  ],
  ...extra,
});
const reads = (player: Player) => player.doc.parts.flatMap((p, i) => (p.text ? [Number(player.words(i))] : []));

test("a motion counts to whatever the app has set, one after another, and lands on time", () => {
  const player = new Player(built(chart()));
  for (const [day, value] of [40, 100, 7].entries()) player.set(`day${day + 1}`, value);
  run(player, 0.2);
  assert.deepEqual(reads(player), [0, 0, 0, 0], "nothing gets through before it starts");
  player.fire("show");
  run(player, 0.24);
  const [first, second, third] = reads(player);
  assert.ok(first > 0 && first < 40 && second === 0 && third === 0, `${[first, second, third]}`);
  run(player, 0.76);
  assert.deepEqual(reads(player), [40, 100, 7, 147]);
  player.set("day3", 60);
  run(player, TICK);
  assert.deepEqual(reads(player), [40, 100, 60, 200], "later changes come through as they are");
  player.set("day1", 10);
  player.fire("show");
  run(player, TICK);
  assert.ok(reads(player).every((v) => v < 10), "shown again, it counts from 0 again");
  run(player, 1);
  assert.deepEqual(reads(player), [10, 100, 60, 170]);
});

test("a drive can wait for one value, and give each numbered part its own", () => {
  const doc = built(chart());
  const player = new Player(doc, { today: 2 });
  const lit = () => [1, 2, 3].filter((n) => player.tints(doc.parts.findIndex((p) => p.id === `bar${n}`), "fill").length);
  assert.deepEqual(lit(), [2], "a choice doesn't wait for the count");
  player.set("today", 3);
  run(player, TICK);
  assert.deepEqual(lit(), [3]);
  const wrong = (drive: object) => () => built(chart({ drives: [{ input: "today", move: "bar1.x", to: [0, 1], ...drive }] }));
  assert.throws(wrong({}), /must be two different numbers.*write "is"/);
  assert.throws(wrong({ is: "#" }), /"move" needs one too/);
  assert.throws(wrong({ is: true }), /must be a number or "#", like "today" itself/);
  assert.throws(wrong({ is: 1, from: [0, 1] }), /leave out "from"/);
  assert.throws(wrong({ input: "week#", from: [0, 1] }), /no inputs called "week1"/);
  assert.throws(wrong({ from: [0, 1], move: "bar1.driven" }), /for motions to say/);
});

test("with reduced motion, what an input moves is there at once, and colors still fade", () => {
  const drives: Source["drives"] = [{ input: "day1", move: "bar1.scaleY", from: [0, 100], to: [0, 1], smooth: 0.5 }, { input: "today", is: 1, move: "bar1.fill", to: ["$quiet", "$today"], smooth: 0.5 }];
  const player = new Player(built(chart({ drives, layers: {} })));
  player.reduced = true;
  player.set("day1", 50);
  player.set("today", 1);
  run(player, TICK);
  assert.equal(player.world[1 * 6 + 3], 0.5);
  const [{ weight }] = player.tints(1, "fill");
  assert.ok(weight > 0 && weight < 0.1, `${weight}`);
});

test("opening with values goes straight to where they lead", () => {
  const doc = built(tabs());
  const player = new Player(doc, { tab: 2, day1: 1 });
  const sent: string[] = [];
  player.onEvent = (name) => sent.push(name);
  const look = () => [player.states[0], player.world[4], player.world[2 * 6 + 3], player.world[3 * 6 + 3]].map((v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v));
  const opened = look();
  assert.deepEqual(opened, ["at2", 60, 1, 0]);
  for (let k = 0; k < 60; k++) player.step();
  assert.deepEqual([look(), sent], [opened, []]);
  player.set("tab", 1);
  player.step();
  assert.equal(player.states[0], "at1");
});

test("what is put somewhere else at once doesn't yank what hangs on it", () => {
  const player = new Player(built(tabs()));
  const lean = () => Math.abs(Math.atan2(player.world[6 + 1], player.world[6]));
  for (let k = 0; k < 30; k++) player.step();
  player.set("tab", 3);
  for (let k = 0; k < 60; k++) {
    player.step();
    assert.ok(lean() < 0.01, `leans ${lean()}`);
  }
});

test("a part travels along its route, facing the way it goes", () => {
  const source = box({
    parts: [
      { id: "plane", shape: "M20 80L0 72V88Z", pivot: [10, 80], offset: [5, 0], route: { path: "M10 80H50A20 20 0 0 0 50 40H30", turn: true }, fill: "#336699" },
      { id: "flag", parent: "plane", pivot: [0, 80], shape: { rect: [-4, 78, 4, 4] }, fill: "#336699" },
    ],
    rig: {},
    inputs: { level: 0 }, drives: [{ input: "level", move: "plane.travel", from: [0, 2], to: [0, 2], smooth: 0 }],
    motions: { still: { beats: [{ do: "hold" }] } }, layers: { main: { start: "still", states: { still: { motion: "still" } } } },
  });
  const player = new Player(built(source));
  const total = 60 + 20 * Math.PI;
  const at = (length: number) => {
    player.set("level", length / total);
    player.step();
    const [a, b, , , x, y] = player.world.slice(0, 6);
    return [x, y, (Math.atan2(b, a) * 180) / Math.PI].map((v) => Math.round(v * 10) / 10 + 0);
  };
  assert.deepEqual(at(0), [15, 80, 0], "at the start it is as drawn, offset and all");
  assert.deepEqual(at(20), [35, 80, 0]);
  const [x, y, turn] = at(40 + 10 * Math.PI);
  assert.ok(Math.hypot(x - 75, y - 60) < 0.2 && Math.abs(turn + 90) < 2, `half way round the bend it is at ${x}, ${y}, turned by ${turn}`);
  const [fx, fy] = player.world.slice(10, 12);
  assert.ok(Math.hypot(fx - 75, fy - 70) < 0.5, "its children come along");
  assert.deepEqual(at(total).map((v, i) => (i < 2 ? v : Math.abs(v))), [35, 40, 180]);
  assert.deepEqual(at(total + 10).slice(0, 2), [25, 40], "past the end it goes straight on");
});

test("feet stay planted while the body crouches", () => {
  const player = new Player(gami());
  const foot = index("footL") * 6;
  const body = index("body") * 6;
  const [fx, fy, by] = [player.world[foot + 4], player.world[foot + 5], player.world[body + 5]];
  player.fire("poke");
  run(player, 0.22);
  assert.ok(player.world[body + 5] > by + 8, "body sinks");
  assert.ok(Math.hypot(player.world[foot + 4] - fx, player.world[foot + 5] - fy) < 0.01, "foot doesn't move");
});

test("interrupting at any moment never jumps", () => {
  /** How much further anything moves in the tick of an interruption than in the tick before it. */
  const kick = (doc: Doc, when: number) => {
    const player = new Player(doc);
    player.fire("poke");
    run(player, when);
    const step = () => {
      const before = player.world.slice();
      player.step();
      return Math.max(...before.map((v, i) => Math.abs(player.world[i] - v)));
    };
    const usual = step();
    player.fire("ruffle");
    return step() - usual;
  };
  const times = Array.from({ length: 32 }, (_, i) => i * 0.05);
  const blended = times.map((t) => kick(gami(), t));
  // Covering the height of a hop within a 0.14 s fade takes about 8 units a tick at its fastest.
  assert.ok(Math.max(...blended) < 10, `worst ${Math.max(...blended)}`);

  const cut = gami();
  for (const state of cut.layers[0].states) state.fade = 0;
  assert.ok(Math.max(...times.map((t) => kick(cut, t))) > 40, "without a fade the same interruption does jump");
});

test("a loop that starts over isn't mistaken for speed", () => {
  const spinning = built(box({
    inputs: { on: true },
    motions: { go: { loop: true, beats: [{ do: "spin", for: 0.5 }, { do: "drift", part: "body", distance: 50, for: 0.5, at: 0 }] } },
    layers: { main: { start: "go", states: { go: { motion: "go", when: [{ input: "on", is: false, to: "halt" }] }, halt: {} } } },
  }));
  for (let ticks = 50; ticks < 72; ticks++) {
    const player = new Player(spinning);
    for (let k = 0; k < ticks; k++) player.step();
    player.set("on", false);
    const x = () => player.world[1 * 6 + 4];
    const from = x();
    const seen = Array.from({ length: 60 }, () => (player.step(), x()));
    assert.ok(Math.min(...seen) > 95 && Math.max(...seen) < from + 10, `after ${ticks} ticks it goes from ${from} to ${Math.min(...seen)} and ${Math.max(...seen)}`);
  }
});

test("events arrive once each, in every round of a loop, and can fire the next trigger", () => {
  const doc = built(box({
    inputs: { go: "trigger" },
    motions: {
      loop: { loop: true, beats: [{ do: "hold", for: 0.25, send: "a" }, { do: "hold", for: 0.25, send: "b" }] },
      once: { beats: [{ send: "start" }, { pose: { "body.x": 5 }, for: 0.2 }, { send: "end" }] },
    },
    layers: { main: { start: "loop", states: { loop: { motion: "loop", on: { go: "once" } }, once: { motion: "once" } } } },
  }));
  const player = new Player(doc);
  const heard: string[] = [];
  player.onEvent = (name) => {
    heard.push(name);
    if (heard.length === 4) player.fire("go");
  };
  run(player, 2);
  assert.deepEqual(heard, ["b", "a", "b", "a", "start", "end"]);
});

test("reduced motion keeps the colors and the end result, but not the movement", () => {
  const motions = {
    hop: { beats: [{ pose: { "body.y": -40, "body.fill": "#ff0000" }, for: 0.2 }, { pose: { "body.y": 0 }, for: 0.2 }] },
    slide: { beats: [{ pose: { "body.x": 30 }, for: 0.2 }] },
    spin: { loop: true, essential: true, tracks: { "body.rotate": [[0, 0], [1, 360, "linear"]] } } as const,
  } as const;
  const play = (name: keyof typeof motions, seconds: number) => {
    const doc = built(box({ motions: { [name]: motions[name] as never }, layers: { main: { start: "s", states: { s: { motion: name } } } } }));
    const player = new Player(doc);
    player.reduced = true;
    run(player, seconds);
    return player;
  };
  const hop = play("hop", 0.1);
  assert.equal(hop.world[11], 180);
  assert.ok(hop.tints(1, "fill")[0].weight > 0.1);
  assert.equal(play("slide", 0.01).world[10], 130);
  assert.ok(Math.abs(play("spin", 0.25).world[6]) < 1e-6);
});

test("with reduced motion a loop stops as a whole, and nothing glides or bends into place", () => {
  const doc = built(box({
    parts: [
      { id: "plane", shape: "M0 0L10 0L10 10Z", fill: "#000000", morphs: { wide: "M0 0L30 0L30 10Z" } },
      { id: "trail", shape: "M0 20L100 20", stroke: { color: "#000000", width: 2 } },
    ],
    rig: {}, inputs: { land: "trigger" },
    motions: {
      fly: { loop: true, tracks: { "plane.x": [[0, 0], [1, 50]], "trail.end": [[0, 0.2], [1, 1]], "plane.opacity": [[0, 1], [1, 0]] } },
      land: { beats: [{ pose: { "plane.wide": 1, "plane.y": 40, "trail.end": 1 }, for: 0.4 }] },
    },
    layers: { main: { start: "fly", states: { fly: { motion: "fly", on: { land: "land" } }, land: { motion: "land", fade: 0.3 } } } },
  }));
  const player = new Player(doc);
  player.reduced = true;
  run(player, 0.5);
  assert.deepEqual([player.world[4], player.alpha[0], Math.round(player.trimmed(1)![0].pts.at(-2)!)], [5, 1, 20], "nothing has left its place");
  player.fire("land");
  player.step();
  assert.equal(player.world[5], 45);
  assert.equal(Math.max(...player.outline(0)[0].filter((_, k) => k % 2 === 0)), 30);
  assert.ok(player.trimmed(1)![0].pts.at(-2)! < 40, "a line still draws itself");
});

test("the state it opens in doesn't announce itself", () => {
  const doc = built(box({
    inputs: { tap: "trigger" },
    motions: { off: { beats: [{ do: "hold", for: 0.2, send: "off" }, { send: "later" }] }, on: { beats: [{ do: "hold", send: "on" }] } },
    layers: { main: { start: "off", states: { off: { motion: "off", on: { tap: "on" } }, on: { motion: "on", on: { tap: "off" } } } } },
  }));
  const player = new Player(doc), heard: string[] = [];
  player.onEvent = (name) => heard.push(name);
  run(player, 0.1);
  assert.deepEqual(heard, []);
  for (let k = 0; k < 2; k++) { player.fire("tap"); run(player, 0.1); }
  run(player, 0.2);
  assert.deepEqual(heard, ["on", "off", "later"]);
});

test("a line about to be drawn shows nothing, not even a dot", () => {
  const { doc } = load(readFileSync(new URL("../examples/ui/status.motion.json", import.meta.url), "utf8"));
  const player = new Player(doc!), slash = doc!.parts.findIndex((p) => p.id === "slash2");
  for (let k = 0; k < 36; k++) player.step();
  player.fire("fail");
  // slash2 starts 0.42 seconds in.
  for (let k = 0; k < 50; k++) {
    player.step();
    assert.deepEqual(player.trimmed(slash), [], `at tick ${k}`);
  }
  for (let k = 0; k < 40; k++) player.step();
  assert.equal(player.trimmed(slash), null, "all of it is there in the end");
});

test("a motion turns round where it is, and one that stood still goes on from there", () => {
  const player = new Player(rewound);
  const at = (id: string, k: number) => player.world[rewound.parts.findIndex((p) => p.id === id) * 6 + k];
  const [shut, rest] = [at("card", 5), at("belt", 4)];
  const events: string[] = [];
  player.onEvent = (name) => events.push(name);
  player.set("open", true);
  run(player, 0.6);
  const out = at("card", 5);
  assert.ok(out < shut - 5 && out > shut - 34, "halfway out");
  player.set("open", false);
  let top = out;
  for (let k = 0; k < 90; k++) {
    player.step();
    top = Math.min(top, at("card", 5));
  }
  assert.ok(top > out - 5, `the card goes on to ${top} from ${out} before it turns round`);
  assert.deepEqual([player.states[0], Math.round(at("card", 5) - shut), events], ["shut", 0, ["creak", "up"]], "nothing is sent on the way back");

  player.set("going", false);
  const way = [at("belt", 4)];
  for (let k = 0; k < 60; k++) way.push((player.step(), at("belt", 4)));
  // Left by 40 a second, and round again after 20.
  const steps = way.slice(1).map((x, k) => (way[k] - x + 20) % 20);
  assert.ok(steps.every((v, k) => v < 0.34 && (!k || v <= steps[k - 1] + 1e-6)), `slows down without going back: ${steps.map((v) => v.toFixed(2))}`);
  const stopped = at("belt", 4);
  run(player, 0.5);
  assert.ok(Math.abs(at("belt", 4) - stopped) < 0.01);
  assert.notEqual(Math.round(stopped), Math.round(rest));
  player.set("going", true);
  player.step();
  assert.ok(Math.abs(at("belt", 4) - stopped) < 1, "goes on from where it stopped");
});

test("a number that takes its time keeps stages in order when the app sets the last one at once", () => {
  const player = new Player(stages);
  const stem = () => player.world[3];
  player.set("progress", 100);
  assert.equal(player.get("progress"), 100, "the app reads back what it set");
  while (player.states[0] === "shut") player.step();
  assert.ok(stem() > 0.97 && player.ticks > 30, `blooms after ${player.ticks} ticks with the stem at ${stem()}`);
  run(player, 4);
  assert.equal(player.words(3), "100%");
  player.set("progress", 0);
  run(player, 4);
  assert.deepEqual([player.states[0], stem()], ["shut", 0], "arrives at the very number");

  const opened = new Player(stages, { progress: 100 });
  assert.deepEqual([opened.states[0], opened.words(3)], ["open", "100%"], "there is nothing to wait for when it opens like that");
  const problems = load(JSON.stringify(box({ inputs: { a: { value: true, smooth: 1 } as never } }))).problems;
  assert.ok(problems.some((p) => p.level === "error" && p.message.includes('{"value": 0, "smooth": 1.2}')));
});

test("a line squashed flat is gone, like a shape", () => {
  const doc = built(box({ parts: [{ id: "lid", pivot: [100, 100] }, { id: "shine", parent: "lid", shape: "M40 80H160", stroke: { color: "#ff0000", width: 10 } }], rig: {}, motions: { flat: { tracks: { "lid.scaleY": [[0, 0]] } } } }));
  const canvas = createCanvas(200, 200);
  const ctx = canvas.getContext("2d");
  draw(ctx as unknown as CanvasRenderingContext2D, new Player(solo(doc, 0)));
  assert.ok(ctx.getImageData(0, 0, 200, 200).data.every((v: number) => v === 0));
});

test("the last side of a closed outline is drawn like the others", () => {
  const player = new Player(built(box({
    parts: [{ id: "frame", shape: "M20 20H60V60H20Z", stroke: { color: "#336699", width: 4 } }], rig: {},
    motions: { half: { tracks: { "frame.end": [[0, 0.875]] } } }, layers: { main: { start: "half", states: { half: { motion: "half" } } } },
  })));
  assert.deepEqual(player.trimmed(0)![0].pts.slice(-2).map((v) => Math.round(v)), [20, 40]);
});

test("conditions and inputs", () => {
  const doc = built(box({
    inputs: { asleep: false, speed: 0 },
    motions: { nap: { beats: [{ pose: { "body.rotate": 90 } }] } },
    layers: { main: { start: "up", states: { up: { when: [{ input: "asleep", is: true, to: "down" }] }, down: { motion: "nap", when: [{ input: "speed", above: 0.5, to: "up" }] } } } },
  }));
  const player = new Player(doc);
  run(player, 0.1);
  assert.deepEqual(player.states, ["up"]);
  player.set("asleep", true);
  run(player, 0.1);
  assert.deepEqual(player.states, ["down"]);
  player.set("asleep", false);
  player.set("speed", 1);
  run(player, 0.1);
  assert.deepEqual(player.states, ["up"]);
});

test("a shape bends along its bones", () => {
  const doc = built(box({
    parts: [
      { id: "base", pivot: [100, 180] },
      { id: "top", parent: "base", pivot: [100, 100], tip: [100, 20] },
      { id: "tail", shape: "M90 180L90 20L110 20L110 180Z", fill: "#000000", bones: ["base", "top"] },
    ],
    motions: { bend: { beats: [{ pose: { "top.rotate": 90 }, for: 0.5 }] } },
    layers: { main: { start: "bend", states: { bend: { motion: "bend" } } } },
    rig: {},
  }));
  const player = new Player(doc);
  const rest = player.outline(2)[0];
  assert.deepEqual(rest.slice(0, 2), [90, 180]);
  run(player, 0.6);
  const bent = player.outline(2)[0];
  assert.ok(Math.abs(bent[1] - 180) < 1, "the base stays put");
  const tip = Math.max(...bent.filter((_, i) => i % 2 === 0));
  assert.ok(tip > 175 && tip < 182, `the tip swings out to the side (${tip})`);
});

test("a share limits how far a shape goes along with a bone, and the others hold the rest", () => {
  const parts = (bones: unknown) => [
    { id: "base", pivot: [100, 180], tip: [100, 100] },
    { id: "side", pivot: [100, 100], tip: [100, 20] },
    { id: "tail", shape: "M90 180L90 20L110 20L110 180Z", fill: "#000000", bones },
  ];
  const source = (bones: unknown) => ({ format: 1, name: "a", size: [200, 200], parts: parts(bones), motions: { slide: { beats: [{ pose: { "side.x": 40 } }] } } });
  const tip = (bones: unknown) => {
    const player = new Player(solo(load(JSON.stringify(source(bones))).doc!, 0));
    run(player, 2);
    return bounds(player.outline(2)).maxX - 110;
  };
  const free = tip(["base", "side"]);
  assert.ok(free > 38, `${free}`);
  assert.equal(tip({ base: 1, side: 1 }), free);
  assert.ok(Math.abs(tip({ base: 1, side: 0.3 }) - free * 0.3) < 0.1);
  assert.equal(tip({ base: 1, side: 0 }), 0);
  const said = (bones: unknown) => load(JSON.stringify(source(bones))).problems[0].message;
  assert.match(said({ base: 1, side: 3 }), /must be from 0 to 1/);
  assert.match(said({ base: 0.5, side: 0.5 }), /needs a bone with 1/);
});

test("a limb without a joint reaches from end to end, however near or far its target is", () => {
  const { doc } = load(JSON.stringify({
    format: 1, name: "a", size: [200, 200],
    parts: [{ id: "paw", pivot: [100, 150], shape: { rect: [90, 145, 30, 10] }, fill: "#333333" }, { id: "leg", limb: { from: [100, 50], to: "paw", bend: 0 }, shape: { rect: [90, 50, 20, 100] }, fill: "#cb741d" }],
    motions: { near: { beats: [{ pose: { "paw.y": -60 } }] }, far: { beats: [{ pose: { "paw.y": 40 } }] } },
  }));
  for (const [motion, bottom] of [[0, 90], [1, 190]]) {
    const player = new Player(solo(doc!, motion));
    run(player, 2);
    const { minX, maxX, minY, maxY } = bounds(player.outline(doc!.parts.findIndex((p) => p.id === "leg")));
    assert.deepEqual([minX, maxX, minY, maxY].map(Math.round), [90, 110, 50, bottom]);
  }
});
