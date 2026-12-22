import { readFileSync } from "node:fs";
import { compile } from "../src/compile.ts";
import type { Doc } from "../src/doc.ts";
import type { Source } from "../src/source.ts";

export const gamiPath = new URL("../examples/gami/gami.limber.json", import.meta.url).pathname;
export const gamiText = readFileSync(decodeURIComponent(gamiPath), "utf8");

/** A box that stands on the ground, plus whatever the test needs. */
export function box(extra: Partial<Source> = {}): Source {
  return {
    limber: 1, name: "Box", size: [200, 200],
    parts: [
      { id: "root", pivot: [100, 180] },
      { id: "body", parent: "root", pivot: [100, 180], shape: { rect: [70, 120, 60, 60] }, fill: "#336699" },
    ],
    rig: { root: "root", body: "body" },
    ...extra,
  };
}

export function built(source: Source): Doc {
  const { doc, problems } = compile(source);
  if (!doc) throw new Error(problems.map((p) => `${p.path.join(".")}: ${p.message}`).join("\n"));
  return doc;
}

/** A small character that uses everything made for characters: twins, hoses and looks. */
export const figure = (extra: Partial<Source> = {}): Source => ({
  limber: 1, name: "Figure", size: [200, 200],
  parts: [
    { id: "root", pivot: [100, 180] },
    { id: "footL", parent: "root", pivot: [80, 180], shape: { rect: [66, 170, 22, 10] }, fill: "#222222", mirror: "twin" },
    { id: "body", parent: "root", pivot: [100, 170], shape: { rect: [70, 80, 60, 90, 20] }, fill: "#3366cc" },
    { id: "head", parent: "body", pivot: [100, 80], shape: { ellipse: [100, 55, 30, 28] }, fill: "#ffcc99" },
    { id: "smile", parent: "head", shape: "M90 62Q100 70 110 62", stroke: { color: "#222222", width: 3 } },
    { id: "grin", parent: "head", shape: "M88 60H112Q100 78 88 60Z", fill: "#222222" },
    { id: "armL", parent: "body", hose: { path: "M70 90L70 130", width: 10 }, fill: "#ffcc99", mirror: "twin" },
    { id: "sleeveL", shape: { along: "armL", span: [0, 0.5], width: [14, 13], ends: [1, 0.3] }, fill: "#3366cc", mirror: "twin" },
    { id: "handL", parent: "armL", shape: { ellipse: [70, 134, 7, 7] }, fill: "#ffcc99", mirror: "twin" },
  ],
  looks: { face: { calm: ["smile"], happy: { show: ["grin"], pose: { "head.y": -2 } } } },
  inputs: { cheer: "trigger" },
  motions: {
    idle: { loop: true, alternate: true, beats: [{ pose: { "arm*.rotate": 6, "arm*.curl": 10, "body.rotate": 2 }, for: 0.5, ease: "sine" }, { pose: { "arm*.rotate": 0, "arm*.curl": 0, "body.rotate": 0 }, for: 0.5, ease: "sine" }] },
    cheer: { look: { face: "happy" }, beats: [{ do: "anticipate" }, { do: "jump", height: 30, pose: { "arm*.rotate": 120, "arm*.curl": 40, "armR.stretch": 0.2 } }, { do: "squash" }, { do: "settle", look: { face: "calm" } }] },
  },
  layers: { main: { start: "idle", on: { cheer: "cheer" }, states: { idle: { motion: "idle" }, cheer: { motion: "cheer", then: "idle", fade: 0.25 } } } },
  ...extra,
});

/** Moves made for a character twice the size of `figure`, with a tail. */
export const moves: Source = {
  limber: 1, name: "Moves", size: [400, 400], parts: [],
  inputs: { hello: "trigger", wag: "trigger" },
  motions: {
    idle: { loop: true, beats: [{ do: "breathe" }] },
    wave: { beats: [{ pose: { "arm*.rotate": 100, "body.y": -20, "tail.rotate": 10 } }] },
    wag: { needs: ["tail"], beats: [{ pose: { "tail.rotate": 30 } }] },
  },
  layers: { body: { start: "idle", on: { hello: "wave", wag: "wag" }, states: { idle: { motion: "idle" }, wave: { motion: "wave", then: "idle" }, wag: { motion: "wag", then: "idle" } } } },
};
