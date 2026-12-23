import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../src/compile.ts";
import { Y } from "../src/doc.ts";
import type { Doc } from "../src/doc.ts";
import { bounds } from "../src/path.ts";
import { Player, sample, solo } from "../src/player.ts";
import type { Source, SourceMotion, SourcePart } from "../src/source.ts";
import { box, built } from "./helpers.ts";

const message = (source: Source) => compile(source).problems.map((p) => `${p.path.join(".")}: ${p.message}`).join("\n");

test("parts can repeat, and what is in them comes along", () => {
  const row = (parts: SourcePart[]): Source => ({
    format: 1, name: "Row", size: [200, 100], parts, inputs: { day1: "M", day2: "T", day3: "W", picked: 0 },
    drives: [{ input: "picked", is: "#", move: "bar#.y", to: [0, -5] }], taps: { "bar#": { picked: "#" } },
  });
  const doc = built(row([
    { id: "col#", repeat: { times: 3, by: [40, 2] }, pivot: [20, 90] },
    { id: "slot#", parent: "col#", shape: { rect: [10, 10, 20, 80] } },
    { id: "bar#", parent: "col#", clip: "slot#", shape: { rect: [10, 40, 20, 50] }, fill: "#336699" },
    { id: "label#", parent: "col#", text: { value: "{day#}", at: [20, 95], size: 10 }, fill: "#112233" },
    { id: "dot#", repeat: { times: 2, by: [0, 10] }, offset: [5, 0], shape: { ellipse: [150, 20, 3, 3] }, fill: "#336699" },
  ]));
  assert.deepEqual(doc.parts.map((p) => p.id), ["col1", "col2", "col3", "slot1", "slot2", "slot3", "bar1", "bar2", "bar3", "label1", "label2", "label3", "dot1", "dot2"]);
  const player = new Player(doc);
  const place = (id: string) => [...player.world.subarray(doc.parts.findIndex((p) => p.id === id) * 6).subarray(4, 6)];
  assert.deepEqual([place("bar1"), place("bar3"), place("dot2")], [[20, 65], [100, 69], [155, 30]]);
  assert.deepEqual([doc.parts[8].clip, player.words(11)], [[5], "W"]);
  assert.ok(player.tap(100, 60));
  assert.equal(player.get("picked"), 3);
  const bar = { shape: { rect: [10, 40, 20, 50] }, fill: "#336699" };
  assert.throws(() => built(row([{ id: "bar#", ...bar }])), /Say how many: "repeat"/);
  assert.throws(() => built(row([{ id: "bar", repeat: { times: 2 }, ...bar }])), /end its name in "#"/);
  assert.throws(() => built(row([{ id: "bar#", repeat: { times: 0 }, ...bar }])), /whole number from 1/);
});

test("mistakes are located and explained", () => {
  const cases: [Partial<Source>, RegExp][] = [
    [{ motions: { a: { beats: [{ do: "jmup" }] } } }, /motions\.a\.beats\.0\.do: no verb called "jmup"\. Did you mean "jump"\?/],
    [{ motions: { a: { beats: [{ pose: { "bdy.x": 1 } }] } } }, /no part called "bdy"\. Did you mean "body"\?/],
    [{ motions: { a: { beats: [{ pose: { "body.rotation": 1 } }] } } }, /has no property "rotation"\. Did you mean "rotate"\?/],
    [{ motions: { a: { beats: [{ do: "blink" }] } } }, /"blink" needs "rig": \{"eyes"/],
    [{ motions: { a: { beats: [{ do: "jump", ease: "bouncy" }] } } }, /no ease called "bouncy"/],
    [{ layers: { l: { start: "x", states: { idle: {} } } } }, /layers\.l\.start: no state called "x"/],
    [{ layers: { l: { start: "idle", states: { idle: { on: { poke: "idle" } } } } } }, /no input called "poke".*Declare it/],
    [{ parts: [{ id: "a", parent: "b" }, { id: "b", parent: "a" }] }, /is its own ancestor/],
    [{ parts: [{ id: "a", shape: "M0 0L9 9", fill: "$skin" }] }, /no color called "skin"/],
    [{ parts: [{ id: "a", shape: "M0 0L9 9" }] }, /would be invisible/],
    [{ motions: { a: { beats: [{ pose: { "body.end": 0 } }] } } }, /"body" has no stroke/],
    [{ motions: { a: { beats: [{ pose: { "root.fill": "#000000" } }] } } }, /"root" has no fill to change/],
    [{ motions: { a: { tracks: { "body.fill": [[0, 3]] } } } }, /motions\.a\.tracks\.body\.fill: "3" is not a color/],
    [{ parts: [{ id: "a", shape: "M0 0L9 9", fill: { linear: { from: [0, 0], to: [9, 9] }, stops: [{ at: 0, color: "#000000" }, [1, "#ffffff"]] as never } }] }, /parts\.0\.fill\.stops\.0: must be a \[position, color\] pair/],
    [{ parts: [{ id: "a", shape: "M0 0L9 9L0 9Z", fill: "#000000", morphs: { big: "M0 0L9 9Z" } }] }, /has 1 segments but the shape has 2/],
  ];
  for (const [extra, expected] of cases) assert.match(message(box(extra)), expected);
});

test("unknown fields are errors, not silently ignored", () => {
  const source = box();
  Object.assign(source.parts[1], { fil: "#000000" });
  assert.match(message(source), /parts\.1\.fil: unknown field "fil"\. Did you mean "fill"\?/);
});

test("beats that fight over a property are rejected", () => {
  const beats = [{ pose: { "body.x": 10 }, for: 1 }, { pose: { "body.x": 20 }, at: 0.2, for: 0.3 }];
  assert.match(message(box({ motions: { a: { beats } } })), /beats\.1: moves "body\.x" while an earlier beat is still moving it until 1s/);
});

test("pivots and shapes are in canvas space, and offsets carry children along", () => {
  const doc = built(box({
    parts: [
      { id: "a", pivot: [50, 50], offset: [5, 0] },
      { id: "b", parent: "a", pivot: [60, 70], shape: { rect: [60, 70, 10, 10] }, fill: "#000000" },
    ],
    rig: {},
  }));
  assert.deepEqual([doc.parts[0].x, doc.parts[0].y], [55, 50]);
  assert.deepEqual([doc.parts[1].x, doc.parts[1].y], [10, 20]);
  assert.deepEqual(doc.parts[1].paths![0].pts.slice(0, 2), [0, 0]);
});

test("a jump pushes off, then follows a true parabola back to the ground", () => {
  const doc = built(box({ motions: { a: { beats: [{ do: "jump", height: 60, for: 0.49 }] } } }));
  const y = doc.motions[0].tracks.find((t) => doc.slots[t.slot].part === 0)!.keys;
  assert.deepEqual(y.map((k) => [k.t, k.v]), [[0.09, 0], [0.29, -60], [0.49, 0]]);
});

/** Three dots in a row. */
const dots = (motion: SourceMotion, extra: Partial<Source> = {}) => built({
  format: 1, name: "Dots", size: [100, 40], motions: { go: motion },
  parts: [10, 1, 2].map((n) => ({ id: `dot${n}`, shape: { ellipse: [10 * n, 20, 4, 4] }, fill: "#336699" })), ...extra,
});
const times = (doc: Doc, id: string, prop = Y) => doc.motions[0].tracks.find((t) => doc.parts[doc.slots[t.slot].part].id === id && doc.slots[t.slot].prop === prop)!.keys.map((k) => k.t);

test("numbered parts take turns, in the order of their numbers", () => {
  const up = { pose: { "dot#.y": -5 }, for: 0.2 };
  const doc = dots({ beats: [{ ...up, stagger: 0.1 }, { do: "hold", send: "done" }] });
  assert.deepEqual(["dot1", "dot2", "dot10"].map((id) => times(doc, id)), [[0, 0.2], [0.1, 0.3], [0.2, 0.4]]);
  assert.equal(doc.motions[0].events![0].t, 0.4, "the next beat waits for the last dot");
  assert.deepEqual(times(dots({ beats: [{ ...up, stagger: -0.1 }] }), "dot1"), [0.2, 0.4], "below 0 the last goes first");
  assert.deepEqual(times(dots({ beats: [{ do: "pop", part: "dot#", stagger: 0.1 }] }), "dot2", 3), [0, 0.1, 0.48]);

  const whole = dots({ stagger: 0.1, beats: [up, { do: "settle", for: 0.3 }] });
  assert.deepEqual(times(whole, "dot10"), [0.2, 0.4, 0.7]);
  assert.equal(whole.motions[0].duration, 0.7);
  assert.deepEqual(times(dots({ stagger: 0.1, tracks: { "dot#.y": [[0, 0], [0.2, -5]] } }), "dot2"), [0.1, 0.3]);
  assert.throws(() => dots({ beats: [{ pose: { "dot1.y": 4 }, stagger: 0.1 }] }), /needs numbered parts/);
  assert.throws(() => dots({ beats: [{ pose: { "star#.y": 4 } }] }), /no parts called "star1", "star2"/);
});

test("a borrowed stagger is left out with the parts it was for", () => {
  const moves: Source = {
    format: 1, name: "Moves", size: [100, 40], parts: [], inputs: { go: "trigger" },
    motions: { wave: { stagger: 0.1, beats: [{ pose: { "dot#.y": -5, "body.y": 2 }, for: 0.2, stagger: 0.1 }] } },
    layers: { main: { start: "wave", states: { wave: { motion: "wave" } } } },
  };
  const { doc, problems } = compile({ format: 1, name: "One", size: [100, 40], use: ["moves"], parts: [{ id: "body", shape: { rect: [0, 0, 9, 9] }, fill: "#336699" }] }, { moves });
  assert.deepEqual(problems, []);
  assert.deepEqual(times(doc!, "body"), [0, 0.2]);
});

test("a staggered loop goes round without a seam", () => {
  const doc = dots({ loop: true, stagger: 0.15, beats: [{ pose: { "dot#.y": -5 }, for: 0.3 }, { pose: { "dot#.y": 0 }, for: 0.3 }] });
  assert.equal(doc.motions[0].duration, 0.6);
  const player = new Player(solo(doc, 0));
  const heights: number[][] = doc.parts.map(() => []);
  for (let i = 0; i < 144; i++) {
    player.step();
    doc.parts.forEach((_, p) => heights[p].push(player.world[p * 6 + 5]));
  }
  for (const row of heights) for (let i = 1; i < row.length; i++) assert.ok(Math.abs(row[i] - row[i - 1]) < 0.4, `jumps at ${i}`);
  // dot1 is the second part in the list and dot2 the third: one does what the other did 18 steps before.
  for (let i = 90; i < 144; i++) assert.ok(Math.abs(heights[2][i] - heights[1][i - 18]) < 0.05);
});

test("staggered loops that turn all the way round, or start afresh, never run backwards", () => {
  const path = (prop: string, value: number) => {
    const doc = dots({ loop: true, stagger: 0.2, beats: [{ pose: { [`dot#.${prop}`]: value }, for: 1, ease: "linear" }] }, { parts: [1, 2].map((n) => ({ id: `dot${n}`, shape: { rect: [10 * n, 20, 4, 4] }, stroke: { color: "#336699", width: 1 } })) });
    const { keys } = doc.motions[0].tracks.find((t) => doc.slots[t.slot].part === 1)!;
    return Array.from({ length: 121 }, (_, i) => sample(keys, i / 120));
  };
  const spin = path("rotate", 360);
  for (let i = 1; i < spin.length; i++) assert.ok(Math.abs(spin[i] - spin[i - 1] - 3) < 0.01, `turns by ${spin[i] - spin[i - 1]} at ${i}`);
  assert.ok(Math.abs(spin[120] - spin[0] - 360) < 0.01);

  const drawn = path("start", 1);
  const falls = drawn.filter((v, i) => i && v < drawn[i - 1] - 1e-6);
  assert.ok(falls.length === 1 && falls[0] < 0.02, `goes back in one step, not through ${falls}`);
});

test("a route has to start at the pivot, and only parts with one can travel", () => {
  const plane = { id: "plane", shape: "M20 10L0 2V18Z", fill: "#336699", route: { path: "M10 10H50" } };
  const go = (part: SourcePart, motion: SourceMotion = { beats: [{ pose: { "plane.travel": 1 } }] }) => ({ format: 1, name: "Go", size: [100, 40], parts: [part], motions: { go: motion } }) as Source;
  assert.equal(message(go(plane)), "");
  assert.match(message(go({ ...plane, pivot: [10, 14] })), /starts at \[10, 10\], away from the pivot of "plane"/);
  assert.match(message(go({ ...plane, route: undefined })), /"plane" has no "route" to travel along/);
  assert.match(message(go({ ...plane, route: { path: "M10 10H50M60 10H70" } })), /must be one line without gaps/);

  const round = { ...plane, route: { path: "M10 10H50V30H10Z" } };
  const keys = (motion: SourceMotion) => built(go(round, motion)).motions[0].tracks[0].keys.map((k) => k.v);
  assert.deepEqual(keys({ loop: true, beats: [{ pose: { "plane.travel": 1 } }] }), [0, 1], "going round is a clean loop");
  assert.deepEqual(keys({ beats: [{ pose: { "plane.travel": 1 } }, { do: "settle" }] }), [0, 1, 1], "after a full round it is home");
  assert.deepEqual(keys({ beats: [{ pose: { "plane.travel": 0.4 } }, { do: "settle" }] }), [0, 0.4, 0]);
});

test("a route can be a line in the drawing", () => {
  const parts: SourcePart[] = [
    { id: "way", shape: "M10 10H50", stroke: { color: "#000000", width: 1 }, opacity: 0 },
    { id: "plane", shape: "M20 10L0 2V18Z", pivot: [10, 10], fill: "#336699", route: { along: "way", turn: true } },
  ];
  const go = { format: 1, name: "Go", size: [100, 40], parts, motions: { go: { beats: [{ pose: { "plane.travel": 1 } }] } } } as Source;
  assert.deepEqual(built(go).parts[1].route, built({ ...go, parts: [parts[0], { ...parts[1], route: { path: "M10 10H50", turn: true } }] }).parts[1].route);
  assert.match(message({ ...go, parts: [parts[0], { ...parts[1], route: { along: "road" } }] }), /road/);
});

test("a part can rest at an angle, and turns on from there", () => {
  const sign = (extra: Partial<SourcePart> = {}): SourcePart => ({ id: "signL", pivot: [40, 100], shape: { rect: [40, 90, 40, 20] }, fill: "#336699", rotate: 90, ...extra });
  const doc = built(box({ parts: [sign({ mirror: "twin" })], rig: {}, motions: { turn: { beats: [{ pose: { "signL.rotate": 90 }, for: 0.1 }] } } }));
  const player = new Player(doc);
  const box4 = (i: number) => { const { minX, minY, maxX, maxY } = bounds(player.outline(i)); return [minX, minY, maxX, maxY].map(Math.round); };
  assert.deepEqual(box4(0), [30, 100, 50, 140], "hangs down");
  assert.deepEqual(box4(1), [150, 100, 170, 140], "as does its mirror image");
  const turned = new Player(solo(doc, 0));
  for (let k = 0; k < 20; k++) turned.step();
  assert.deepEqual(Math.round(bounds(turned.outline(0)).minX), 0, "and points left after another quarter");
});

test("what drifts is out of sight when it comes back, or goes on by whole waves", () => {
  const drift = (beat: object) => {
    const doc = built(box({ motions: { go: { loop: true, beats: [{ do: "drift", part: "body", for: 10, ...beat }] } } }));
    const player = new Player(solo(doc, 0));
    const seen: number[] = [];
    for (let k = 0; k < 1200; k++) { player.step(); seen.push(bounds(player.outline(1)).minX); }
    return seen;
  };
  const jumps = (seen: number[]) => seen.flatMap((x, k) => (k && Math.abs(x - seen[k - 1]) > 1 ? [[seen[k - 1], x].map(Math.round)] : []));
  const across = drift({});
  assert.ok(jumps(across).length && jumps(across).every(([from, to]) => from >= 199 && to <= -59 || from >= 199 && to >= 199 || from <= -59 && to <= -59), JSON.stringify(jumps(across)));
  assert.equal(Math.round(across.at(-1)!), 70, "and it ends where it began");
  assert.ok(Math.max(...drift({ distance: 25 })) <= 95.01);
  assert.ok(Math.min(...drift({ distance: 25, angle: 180 })) >= 44.99);
});

test("a lag holds back a track as well as a beat", () => {
  const first = (lag?: Record<string, number>) => sample(built(box({ motions: { go: { lag, tracks: { "body.x": [[0, 0], [0.4, 40, "linear"]] } } } })).motions[0].tracks[0].keys, 0.2);
  assert.deepEqual([first(), first({ body: 0.1 })].map((v) => Math.round(v as number)), [20, 10]);
});

test("a drive fills numbered parts one after another, and a tap can set a part's own number", () => {
  const doc = dots({ beats: [{ do: "hold" }] }, {
    inputs: { level: 0 }, taps: { "dot#": { level: "#" } },
    drives: [{ input: "level", move: "dot#.scale", from: [0, 1], to: [0.5, 1], smooth: 0, stagger: 1 }],
  });
  const player = new Player(doc);
  assert.ok(player.tap(20, 20));
  assert.equal(player.get("level"), 2);
  player.step();
  assert.deepEqual([1, 2, 0].map((p) => player.world[p * 6]), [1, 1, 0.5]);
  assert.ok(player.tap(100, 20));
  assert.equal(player.get("level"), 10);
  assert.throws(() => dots({ beats: [{ do: "hold" }] }, { inputs: { level: 0 }, taps: { dot1: { level: "#" } } }), /own number/);
});

test("settle returns everything to rest, opacity included", () => {
  const source = box({ motions: { a: { beats: [{ pose: { "body.x": 9, "body.opacity": 0.2 } }, { do: "settle" }] } } });
  source.parts[1].opacity = 0.8;
  const [x, opacity] = built(source).motions[0].tracks;
  assert.equal(x.keys.at(-1)!.v, 0);
  // Stored as an offset from the part's own opacity.
  assert.ok(Math.abs(opacity.keys[1].v + 0.6) < 1e-9 && opacity.keys.at(-1)!.v === 0);
});

test("a drive can scale, color and draw", () => {
  const source = box({
    inputs: { level: 0 },
    drives: [
      { input: "level", move: "body.scale", from: [0, 1], to: [0, 1] },
      { input: "level", move: "body.fill", from: [0, 1], to: ["#336699", "#ff0000"] },
      { input: "level", move: "ring.end", from: [0, 1], to: [0, 1] },
    ],
  });
  source.parts.push({ id: "ring", shape: { ellipse: [100, 60, 20, 20] }, stroke: { color: "#000000", width: 4 } });
  const { drives } = built(source);
  // The color it already has needs no weight, and a stroke is stored as its distance from fully drawn.
  assert.deepEqual(drives.map((d) => d.to), [[0, 1], [0, 1], [0, 1], [-1, 0]]);
});

test("what was there before can vanish and pop up again, and a line is drawn at the beat's own pace", () => {
  const go = (motion: SourceMotion) => built(box({
    parts: [{ id: "dot", shape: { ellipse: [20, 20, 5, 5] }, fill: "#336699" }, { id: "line", shape: "M10 50H90", stroke: { color: "#336699", width: 2 } }], rig: {}, motions: { go: motion },
    layers: { main: { start: "go", states: { go: { motion: "go" } } } },
  }));
  const player = new Player(go({ beats: [{ pose: { "dot.scaleX": 0.8 }, for: 0.2 }, { do: "pop", part: "dot", at: 0.5 }] }));
  while (player.ticks < 24) player.step();
  assert.deepEqual([player.world[0], player.world[3], player.alpha[0]].map((v) => Math.round(v * 100) / 100), [0.8, 1, 1]);
  while (player.ticks < 60) player.step();
  assert.ok(player.world[3] < 0.05, "gone just before it pops up");

  const drawn = go({ beats: [{ do: "draw", part: "line", for: 1, ease: "linear" }] });
  assert.equal(drawn.motions[0].tracks.flatMap((t) => t.keys).at(-1)!.e, undefined);
  const spun: Source = { format: 1, name: "S", size: [40, 40], parts: [{ id: "dot", shape: { ellipse: [20, 20, 5, 5] }, fill: "#336699" }], motions: { go: { beats: [{ do: "pulse", part: "dot", ease: "in" }] } } };
  assert.match(message(spun), /"pulse" has an ease of its own/);
});

test("a drive can change a color wherever it is used, also on a limb", () => {
  const source = box({
    colors: { wall: "#336699", wallDark: "#112233", door: "#336699" }, inputs: { dark: false },
    drives: [{ input: "dark", is: true, move: "$wall", to: ["$wall", "$wallDark"] }, { input: "dark", is: true, move: "#FF0000", to: ["#ff0000", "#440000"] }],
  });
  source.parts.push(
    { id: "wall", shape: { rect: [0, 0, 9, 9] }, fill: "$wall", stroke: { color: "$wall", width: 1 } }, { id: "door", shape: { rect: [0, 0, 9, 9] }, fill: "$door" },
    { id: "foot", pivot: [100, 180], shape: { rect: [95, 175, 10, 5] }, fill: "#ff0000" }, { id: "leg", limb: { from: [100, 120], to: "foot" }, stroke: { color: "$wall", width: 6 } },
  );
  const { parts, slots, drives } = built(source);
  assert.deepEqual(drives.map(({ slot }) => { const { id, tints } = parts[slots[slot].part]; return `${id} ${tints!.at(-1)!.color}`; }), ["wall #112233ff", "wall #112233ff", "leg #112233ff", "foot #440000ff"]);
  assert.match(message({ ...source, drives: [{ input: "dark", is: true, move: "$wallDark", to: ["$wall", "$wallDark"] }] }), /no part has the color \$wallDark/);
  assert.match(message({ ...source, motions: { a: { beats: [{ pose: { "leg.rotate": 9 } }] } }, drives: [] }), /"leg" is a limb and follows its ends/);
});

test("a color hands over to the next one, and settle brings back the first", () => {
  const doc = built(box({ motions: { a: { beats: [{ pose: { "body.fill": "#ff0000" }, for: 1 }, { pose: { "body.fill": "#00ff00" }, for: 1 }, { do: "settle", for: 1 }] } } }));
  assert.deepEqual(doc.parts[1].tints, [{ of: "fill", color: "#ff0000ff" }, { of: "fill", color: "#00ff00ff" }]);
  assert.deepEqual(doc.motions[0].tracks.map((t) => t.keys.map((k) => [k.t, k.v])), [[[0, 0], [1, 1], [2, 0]], [[1, 0], [2, 1], [3, 0]]]);
});

test("a clip holds for everything below its part, along with their own", () => {
  const square = { rect: [0, 0, 20, 20] as [number, number, number, number] };
  const doc = built({
    format: 1, name: "C", size: [40, 40],
    parts: [
      // Listed before the group it hangs on, as something behind it would be.
      { id: "far", parent: "scene", shape: square, fill: "#336699" },
      { id: "panel", shape: square, fill: "#ffffff" }, { id: "hole", shape: square },
      { id: "scene", clip: "panel", pivot: [10, 10] },
      { id: "near", parent: "scene", clip: "hole", shape: square, fill: "#336699" },
      { id: "nearer", parent: "near", clip: "panel", shape: square, fill: "#336699" },
      { id: "free", shape: square, fill: "#336699" },
    ],
  });
  const clips = Object.fromEntries(doc.parts.map((p) => [p.id, p.clip?.map((c) => doc.parts[c].id)]));
  assert.deepEqual(clips, { far: ["panel"], panel: undefined, hole: undefined, scene: undefined, near: ["panel", "hole"], nearer: ["panel", "hole"], free: undefined });
});

test("dashes are cut straight unless told otherwise, and have to show", () => {
  const line = (stroke: object) => compile({ format: 1, name: "D", size: [40, 40], parts: [{ id: "line", shape: "M0 20H40", stroke: { color: "#336699", width: 4, ...stroke } }] });
  assert.equal(line({ dash: [6, 4] }).doc!.parts[0].stroke!.cap, "butt");
  assert.equal(line({}).doc!.parts[0].stroke!.cap, "round");
  assert.deepEqual(line({ dash: [0, 8], cap: "round" }).doc!.parts[0].stroke!.dash, [0, 8]);
  for (const [stroke, says] of [[{ dash: [6] }, /length of a gap/], [{ dash: [-1, 4] }, /length of a gap/], [{ dash: [6, 0] }, /no gaps/], [{ dash: [0, 8] }, /"cap": "round"/]] as const)
    assert.match(line(stroke).problems[0].message, says);
});

test("a shape covers its own edge, or the line that is said to be its edge", () => {
  const line = { color: "#112233", width: 10 };
  const part = (extra: object): Source => ({ format: 1, name: "E", size: [200, 100], axis: 100, parts: [{ id: "armL", shape: { rect: [20, 20, 40, 40] }, fill: "#336699", ...extra }] });
  const doc = built(part({ mirror: "twin", stroke: line, edge: "armL" }));
  assert.deepEqual(doc.parts.map((p) => `${p.id}${p.stroke ? " stroked" : ""}`), ["armL:edge stroked", "armR:edge stroked", "armL", "armR"]);
  const player = new Player(doc);
  const box = (id: string) => { const { minX, maxX } = bounds(player.outline(doc.parts.findIndex((p) => p.id === id))); return [minX, maxX].map((v) => Math.round(v * 10) / 10); };
  assert.deepEqual([box("armL:edge"), box("armL"), box("armR")], [[20, 60], [24.8, 55.2], [144.8, 175.2]]);

  const apart = part({});
  apart.parts.push({ id: "line", shape: "M20 20V60M60 20V60", stroke: line, edge: "armL" });
  const drawn = built(apart);
  assert.deepEqual(drawn.parts.map((p) => p.id), ["armL:edge", "line", "armL"], "the line is drawn between the two");

  const seamed = built(part({ mirror: "twin", edge: "armL" }));
  assert.deepEqual(seamed.parts.map(({ id, stroke }) => [id, stroke!.color]), [["armL", "#336699"], ["armR", "#336699"]], "without a stroke it closes its folds with its own color");
  const [{ minX, maxX }, { width }] = [bounds(seamed.parts[0].paths!.map((c) => c.pts)), seamed.parts[0].stroke!];
  assert.ok(Math.abs(maxX - minX + width - 40) < 0.5, "and is as large as it was drawn");
  assert.match(message({ ...apart, parts: [apart.parts[0], { ...apart.parts[1], edge: "armK" }] }), /no part called "armK"/);
  assert.match(message({ ...apart, parts: [{ ...apart.parts[0], stroke: line }, apart.parts[1]] }), /is for a stroke without a fill, around a shape with a fill and no stroke/);
});
