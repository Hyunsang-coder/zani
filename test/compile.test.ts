import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../src/compile.ts";
import type { Source } from "../src/source.ts";
import { box, built } from "./helpers.ts";

const message = (source: Source) => compile(source).problems.map((p) => `${p.path.join(".")}: ${p.message}`).join("\n");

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

test("a color hands over to the next one, and settle brings back the first", () => {
  const doc = built(box({ motions: { a: { beats: [{ pose: { "body.fill": "#ff0000" }, for: 1 }, { pose: { "body.fill": "#00ff00" }, for: 1 }, { do: "settle", for: 1 }] } } }));
  assert.deepEqual(doc.parts[1].tints, [{ of: "fill", color: "#ff0000ff" }, { of: "fill", color: "#00ff00ff" }]);
  assert.deepEqual(doc.motions[0].tracks.map((t) => t.keys.map((k) => [k.t, k.v])), [[[0, 0], [1, 1], [2, 0]], [[1, 0], [2, 1], [3, 0]]]);
});
