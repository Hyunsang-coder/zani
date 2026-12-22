/** Records what the web player does so the Swift tests can require the same. Run with `npm run fixtures`. */
import { createCanvas } from "@napi-rs/canvas";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { draw } from "../src/canvas.ts";
import type { Doc } from "../src/doc.ts";
import { load } from "../src/file.ts";
import { Player } from "../src/player.ts";
import { box, built, gamiText } from "./helpers.ts";

type Step = [tick: number, action: "fire" | "set" | "tap" | "look", name?: string | [number, number], value?: number];

/** The parts of the format the example doesn't use. */
const extras = built(box({
  colors: { a: "#3366cc" },
  parts: [
    { id: "base", pivot: [100, 180], opacity: 0.9 },
    { id: "mid", parent: "base", pivot: [100, 120] },
    { id: "end", parent: "mid", pivot: [100, 70], tip: [100, 20] },
    { id: "tail", parent: "base", shape: "M85 180L90 20L110 20L115 180Z", fill: { linear: { from: [85, 180], to: [115, 20] }, stops: [[0, "#112233"], [1, "$a"]] }, bones: ["base", "mid", "end"], jiggle: false },
    { id: "ring", shape: "M20 20h40v40h-40ZM30 30h20v20h-20Z", evenOdd: true, fill: "$a", stroke: { color: "#ff000080", width: 3, cap: "butt", join: "miter" } },
    { id: "chain1", pivot: [150, 40], tip: [150, 80], shape: { rect: [145, 40, 10, 40, 5] }, fill: "#885500", jiggle: { damping: 4 } },
    { id: "chain2", parent: "chain1", pivot: [150, 80], tip: [150, 120], shape: { rect: [145, 80, 10, 40] }, fill: "#aa7700", jiggle: { amount: 1, limit: 50 } },
  ],
  rig: {},
  inputs: { go: "trigger", level: 0, asleep: false },
  motions: {
    swing: { loop: true, tracks: { "mid.rotate": [[0, 0], [0.3, 30, { spring: 2 }], [0.8, 0, [0.2, 0.1, 0.4, 1]]], "chain1.x": [[0, 0], [0.4, 12, "linear"], [0.8, 0, "overshoot"]] } },
    curl: { beats: [{ pose: { "end.rotate": 70, "end.scale": 1.2, "base.opacity": 0.3 }, for: 0.4, ease: "hold" }, { pose: { "end.rotate": -20, "ring.scale": 0.5 }, for: 0.3 }] },
  },
  layers: {
    main: { start: "swing", states: { swing: { motion: "swing", when: [{ input: "level", above: 0.5, to: "curl" }] }, curl: { motion: "curl", fade: 0.3, when: [{ input: "asleep", is: true, to: "swing" }] } } },
    turn: { start: "still", states: { still: { on: { go: "spin" } }, spin: { motion: "curl", then: "still", fade: 0 } } },
  },
  drives: [{ input: "level", move: "ring.rotate", from: [0, 1], to: [0, 45] }, { input: "level", move: "ring.scaleX", from: [0, 1], to: [1, 1.5], smooth: 0 }],
}));

/** Two resting places, with the fade doing the travelling. */
const flip = built({
  limber: 1, name: "Switch", size: [120, 72],
  parts: [
    { id: "track", shape: { rect: [12, 13, 96, 46, 23] }, fill: "#c5cad6" },
    { id: "trackOn", parent: "track", shape: { rect: [12, 13, 96, 46, 23] }, fill: "#34c77b", opacity: 0 },
    { id: "knob", parent: "track", shape: { ellipse: [35, 36, 19, 19] }, fill: "#ffffff" },
  ],
  motions: {
    on: { tracks: { "knob.x": [[0, 50]], "trackOn.opacity": [[0, 1]] } },
    off: { tracks: { "knob.x": [[0, 0]], "trackOn.opacity": [[0, 0]] } },
  },
  inputs: { tap: "trigger", press: 0 },
  layers: { switch: { start: "off", states: { off: { motion: "off", fade: 0.22, on: { tap: "on" } }, on: { motion: "on", fade: 0.22, on: { tap: "off" } } } } },
  drives: [{ input: "press", move: "knob.scale", from: [0, 1], to: [0, -0.2] }],
  taps: { track: "tap" },
});

const cases: { name: string; doc: Doc; steps: Step[] }[] = [
  {
    name: "gami", doc: load(gamiText).doc!,
    steps: [
      [0, "look"], [10, "set", "lookX", 0.7], [24, "tap", [200, 235]], [46, "look"], [80, "look"], [112, "look"],
      [120, "tap", [200, 200]], [150, "look"], [171, "fire", "ruffle"], [190, "look"], [230, "look"], [400, "look"],
    ],
  },
  {
    name: "extras", doc: extras,
    steps: [
      [30, "look"], [40, "set", "level", 0.8], [60, "look"], [95, "fire", "go"], [100, "look"], [140, "look"],
      [150, "set", "asleep", 1], [150, "set", "level", 0.2], [165, "look"], [260, "look"],
    ],
  },
  {
    name: "switch", doc: flip,
    steps: [[10, "tap", [35, 36]], [18, "look"], [20, "tap", [90, 36]], [26, "look"], [60, "tap", [60, 36]], [65, "set", "press", 1], [120, "look"]],
  },
];

const round = (v: number) => Number(v.toFixed(4)) + 0;

export function makeFixtures(): Map<string, string | Buffer> {
  const files = new Map<string, string | Buffer>();
  for (const { name, doc, steps } of cases) {
    const player = new Player(doc);
    const looks: object[] = [];
    for (const [tick, action, argument, value] of steps) {
      while (player.ticks < tick) player.step();
      if (action === "fire") player.fire(argument as string);
      else if (action === "set") player.set(argument as string, value!);
      else if (action === "tap") player.tap(...(argument as [number, number]));
      else {
        looks.push({ tick, states: player.states, alpha: [...player.alpha].map(round), outlines: doc.parts.map((_, i) => player.outline(i).map((c) => c.map(round))) });
        const canvas = createCanvas(doc.size[0], doc.size[1]);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        draw(ctx as unknown as CanvasRenderingContext2D, player);
        files.set(`${name}-${tick}.png`, canvas.toBuffer("image/png"));
      }
    }
    files.set(`${name}.json`, JSON.stringify(doc));
    files.set(`${name}.expected.json`, JSON.stringify({ steps: steps.map(([tick, action, argument, value]) => ({ tick, action, name: typeof argument === "string" ? argument : undefined, at: Array.isArray(argument) ? argument : undefined, value })), looks }));
  }
  return files;
}

export const fixtureFolder = fileURLToPath(new URL("../swift/Tests/LimberTests/Fixtures/", import.meta.url));

/** What both example apps play. */
export const compiledExample = fileURLToPath(new URL("../examples/gami/gami.compiled.json", import.meta.url));

if (import.meta.main) {
  mkdirSync(fixtureFolder, { recursive: true });
  const files = makeFixtures();
  for (const [name, content] of files) writeFileSync(fixtureFolder + name, content);
  writeFileSync(compiledExample, files.get("gami.json")!);
}
