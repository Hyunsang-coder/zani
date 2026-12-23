import assert from "node:assert/strict";
import { test } from "node:test";
import { checkMotion } from "../src/checks.ts";
import type { Source, SourceMotion } from "../src/source.ts";
import { load } from "../src/file.ts";
import { box, built, figure, gamiText } from "./helpers.ts";

const found = (source: Source) => checkMotion(built(source), source.rig).map((p) => p.message).join("\n");
const moving = (motion: SourceMotion, extra: Partial<Source> = {}) => found(box({ motions: { m: motion }, ...extra }));

test("the example has nothing to report", () => {
  assert.deepEqual(load(gamiText, true).problems, []);
});

test("a one-frame jump", () => {
  assert.match(moving({ tracks: { "body.x": [[0, 0], [0.3, 0], [0.301, 40], [0.6, 40]] } }), /"body" jumps in a single frame at 0\.3/);
  assert.equal(moving({ tracks: { "body.x": [[0, 0], [0.3, 40], [0.6, 40]] } }), "");
});

test("moving into place while hidden is not a jump", () => {
  assert.equal(moving({ tracks: { "body.x": [[0, 0], [0.3, 0], [0.301, 40], [0.6, 40]], "body.opacity": [[0, 0], [0.3, 0], [0.301, 1], [0.6, 1]] } }), "");
});

test("leaving the canvas", () => {
  assert.match(moving({ beats: [{ do: "jump", height: 150 }] }), /"body" goes \d+ units past the top edge/);
});

test("scenery that starts over may leave the canvas", () => {
  const hills = (motion: SourceMotion) => moving(motion, { rig: {}, parts: [{ id: "hill#", repeat: { times: 2, by: [200, 0] }, shape: { rect: [0, 150, 200.5, 50] }, fill: "#00aa00" }] });
  assert.equal(hills({ loop: true, beats: [{ do: "drift", part: "hill#", distance: 200, angle: 180, for: 8 }] }), "");
  assert.match(hills({ beats: [{ pose: { "hill1.x": -190 }, for: 4 }] }), /"hill1" goes 190 units past the left edge/);
});

test("a loop that doesn't close", () => {
  assert.match(moving({ loop: true, tracks: { "body.rotate": [[0, 0], [0.3, 20]] } }), /doesn't loop cleanly/);
  const faded = { "body.opacity": [[0, 0], [0.1, 1], [0.2, 1], [0.3, 0]] } satisfies SourceMotion["tracks"];
  assert.equal(moving({ loop: true, tracks: { "body.rotate": [[0, 0], [0.3, 20]], ...faded } }), "", "nobody sees it jump back");
});

test("sliding and sinking feet", () => {
  const extra: Partial<Source> = { rig: { feet: ["foot"] }, parts: [{ id: "foot", shape: { rect: [90, 170, 20, 10] }, fill: "#000000" }] };
  assert.match(moving({ beats: [{ pose: { "foot.x": 30 } }] }, extra), /"foot" slides 30 units/);
  assert.match(moving({ beats: [{ pose: { "foot.y": 8 } }] }, extra), /"foot" sinks 8 units/);
  assert.equal(moving({ beats: [{ pose: { "foot.x": 30, "foot.y": -12 } }] }, extra), "");
  const toe: Partial<Source> = { rig: { feet: ["foot"] }, parts: [{ id: "foot", pivot: [92, 178], shape: { rect: [90, 170, 20, 10] }, fill: "#000000" }] };
  assert.equal(moving({ beats: [{ pose: { "foot.rotate": -2, "foot.x": 2 } }] }, toe), "", "it hardly shows how far the toes go as a heel comes up");
});

test("a foot is measured by its sole, and the ground of a walk in place moves with it", () => {
  const foot: Partial<Source> = { rig: { root: "root", body: "body", feet: ["foot"] }, parts: [...box().parts, { id: "foot", pivot: [100, 172], shape: { rect: [90, 170, 20, 10] }, fill: "#000000" }] };
  assert.match(moving({ beats: [{ pose: { "foot.rotate": 40 } }] }, foot), /"foot" sinks 5 units/, "a corner goes under");
  const there = (motion: SourceMotion) => moving({ loop: true, ...motion }, foot);
  const back = (at: number, x: number): [number, number, "linear"] => [at, x, "linear"];
  const steady = there({ tracks: { "foot.x": [[0, 20], back(0.6, -20), back(1, 20)], "foot.y": [[0, 0], back(0.6, 0), back(0.8, -30), back(1, 0)] } });
  assert.match(steady, /^walks in its place\. The ground should go left by 67 units every 1s/);
  assert.match(there({ tracks: { "foot.x": [[0, 20], back(0.3, 20), back(0.6, -20), back(1, 20)], "foot.y": [[0, 0], back(0.6, 0), back(0.8, -10), back(1, 0)] } }), /"foot" slides/);
});

test("a part that comes off its parent, and an overstretched limb", () => {
  const parts: Source["parts"] = [
    { id: "torso", shape: { rect: [70, 70, 60, 60] }, fill: "#000000" },
    { id: "ear", parent: "torso", pivot: [100, 75], shape: { rect: [95, 50, 10, 25] }, fill: "#000000" },
    { id: "hand", parent: "torso", shape: { ellipse: [150, 100, 5, 5] }, fill: "#000000" },
    { id: "arm", parent: "torso", limb: { from: [120, 100], to: "hand" }, stroke: { color: "#000000", width: 4 } },
  ];
  assert.match(moving({ beats: [{ pose: { "ear.y": -20 } }] }, { parts, rig: {} }), /"ear" comes away from "torso"/);
  assert.match(moving({ beats: [{ pose: { "hand.y": -60 } }] }, { parts, rig: {} }), /the limb to "hand" is stretched to 2\d\d%/);
});

test("a reaction that yanks the character out of the air", () => {
  const hopping = (fade?: number) => found(box({
    size: [200, 260],
    motions: { hop: { beats: [{ do: "anticipate" }, { do: "jump", height: 80 }, { do: "squash" }, { do: "settle" }] } },
    inputs: { poke: "trigger" },
    layers: { main: { start: "idle", on: { poke: "hop" }, states: { idle: {}, hop: { motion: "hop", then: "idle", fade } } } },
  }));
  assert.match(hopping(), /with "poke" fired [\d.]+s after "poke": "\w+" is yanked back [\d.]+ times faster/);
  assert.equal(hopping(0.3), "");
});

test("what happens while a part is out of sight is not a yank", () => {
  const card = (hidden: number) => found({
    format: 1, name: "Card", size: [320, 434], parts: [{ id: "card", shape: { rect: [16, 26, 288, 378, 28] }, fill: "#ffffff" }],
    inputs: { show: "trigger", hide: "trigger" },
    motions: {
      away: { tracks: { "card.opacity": [[0, hidden]], "card.y": [[0, 22]] } },
      in: { tracks: { "card.opacity": [[0, hidden], [0.16, 1, "out"]], "card.y": [[0, 22], [0.36, 0, "out"]] } },
      out: { tracks: { "card.opacity": [[0, hidden]], "card.y": [[0, 12]] }, duration: 0.31 },
    },
    layers: { card: { start: "away", on: { show: "in" }, states: { away: { motion: "away", fade: 0 }, in: { motion: "in", fade: 0.12, on: { hide: "out" } }, out: { motion: "out", fade: 0.24, then: "away" } } } },
  });
  assert.equal(card(0), "");
  assert.match(card(1), /"card" is yanked back/);
});

test("a leap out of nowhere is a hint, and a crouch answers it", () => {
  const rig = { root: "root", body: "body" };
  const leap = { do: "jump", height: 40 };
  assert.match(moving({ beats: [leap] }, { rig }), /leaps at 0\.\d+s without winding up/);
  assert.doesNotMatch(moving({ beats: [{ do: "anticipate" }, leap] }, { rig }), /winding up/);
});

test("a crouch counts under a sky as well", () => {
  const leap = { pose: { "root.y": -40 }, for: 0.2 };
  const sky = { ...box(), parts: [{ id: "sky", shape: { rect: [0, 0, 200, 200] as [number, number, number, number] }, fill: "#88bbee" }, ...box().parts] };
  assert.doesNotMatch(moving({ beats: [{ do: "anticipate" }, leap] }, sky), /winding up/);
});

test("scenery that is left on its way rushes back, unless the next state stops the same motion", () => {
  const scene = (halt: object, motions = {}) => found(box({
    inputs: { walking: true }, rig: {},
    parts: [{ id: "street", shape: "M-200 190H400", stroke: { color: "#336699", width: 4, dash: [10, 10] } }],
    motions: { street: { loop: true, beats: [{ do: "drift", part: "street", angle: 180, distance: 60, for: 1 }] }, ...motions },
    layers: { street: { start: "go", states: { go: { motion: "street", when: [{ input: "walking", is: false, to: "halt" }] }, halt } } },
  }));
  assert.match(scene({}), /is left for "halt" with "street" somewhere on its way/);
  assert.equal(scene({ motion: "street", speed: 0 }), "");
  assert.equal(scene({ motion: "gone" }, { gone: { tracks: { "street.opacity": [[0, 0]] } } }), "", "nobody sees it go back");
});

test("arms that do exactly the same are a hint", () => {
  const arms = (pose: Record<string, number>) => found(figure({ motions: { m: { beats: [{ pose }] } }, layers: undefined }));
  assert.match(arms({ "arm*.rotate": 60 }), /"armL" and "armR" do the same thing/);
  assert.doesNotMatch(arms({ "armL.rotate": 60, "armR.rotate": -30 }), /do the same thing/);
});

test("a hand that stays behind a large head is a hint", () => {
  const parts = figure().parts!.map((p) => (p.id === "head" ? { ...p, shape: { ellipse: [100, 55, 60, 40] as [number, number, number, number] } } : p));
  const inHead = (p: (typeof parts)[number]) => p.id === "head" || p.parent === "head";
  const raised = (angle: number, order = [...parts.filter((p) => !inHead(p)), ...parts.filter(inHead)]) =>
    found(figure({ parts: order, motions: { m: { beats: [{ pose: { "armL.rotate": angle } }, { do: "hold", for: 0.3 }] } }, layers: undefined }));
  assert.match(raised(160), /"handL" is out of sight behind the head for 0\.\ds/);
  assert.doesNotMatch(raised(90), /out of sight/, "it shows beside the head");
  assert.doesNotMatch(raised(160, parts), /out of sight/, "the arm is in front");
});

test("what nobody can see is no mistake", () => {
  const parts = [
    { id: "torso", shape: { rect: [20, 20, 60, 60] as [number, number, number, number] }, fill: "#336699" },
    { id: "ear", parent: "torso", pivot: [50, 30] as [number, number], shape: { ellipse: [50, 30, 4, 4] as [number, number, number, number] }, fill: "#336699" },
  ];
  assert.equal(moving({ beats: [{ do: "vanish", part: "torso" }] }, { parts, rig: {} }), "", "a parent that shrinks to nothing leaves nobody behind");

  const window = { id: "window", shape: { rect: [20, 20, 60, 60] as [number, number, number, number] } };
  const van = { id: "van", clip: "window", shape: { rect: [40, 60, 10, 10] as [number, number, number, number] }, fill: "#336699" };
  const lap = { tracks: { "van.x": [[0, 0], [0.3, 60], [0.5, 60], [0.501, -60], [0.7, -60], [1, 0]] as [number, number][] } };
  assert.equal(moving(lap, { parts: [window, van], rig: {} }), "", "out on one side and in on the other");
  assert.match(moving(lap, { parts: [{ ...window, fill: "#ffffff" }, { ...van, clip: undefined }], rig: {} }), /"van" jumps in a single frame/);
  assert.throws(() => built(box({ parts: [window], rig: {}, motions: {}, layers: {}, taps: {}, inputs: {} })), /nothing is clipped to it/);
});
