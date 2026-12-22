import assert from "node:assert/strict";
import { test } from "node:test";
import type { Doc } from "../src/doc.ts";
import { load } from "../src/file.ts";
import { Player, TICK, ease } from "../src/player.ts";
import { EASES } from "../src/verbs.ts";
import { box, built, gamiText } from "./helpers.ts";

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
