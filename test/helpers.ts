import { readFileSync } from "node:fs";
import { compile } from "../src/compile.ts";
import type { Doc } from "../src/doc.ts";
import type { Source } from "../src/source.ts";

export const gamiPath = new URL("../examples/gami/gami.motion.json", import.meta.url).pathname;
export const gamiText = readFileSync(decodeURIComponent(gamiPath), "utf8");

/** A box that stands on the ground, plus whatever the test needs. */
export function box(extra: Partial<Source> = {}): Source {
  return {
    format: 1, name: "Box", size: [200, 200],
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
  format: 1, name: "Figure", size: [200, 200],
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
  format: 1, name: "Moves", size: [400, 400], parts: [],
  inputs: { hello: "trigger", wag: "trigger" },
  motions: {
    idle: { loop: true, beats: [{ do: "breathe" }] },
    wave: { beats: [{ pose: { "arm*.rotate": 100, "body.y": -20, "tail.rotate": 10 } }] },
    wag: { needs: ["tail"], beats: [{ pose: { "tail.rotate": 30 } }] },
  },
  layers: { body: { start: "idle", on: { hello: "wave", wag: "wag" }, states: { idle: { motion: "idle" }, wave: { motion: "wave", then: "idle" }, wag: { motion: "wag", then: "idle" } } } },
};

/** Cut and named the way skill/art.md asks for. */
export const bear = `<svg viewBox="0 0 400 720" xmlns="http://www.w3.org/2000/svg">
<g transform="translate(0 240)" stroke="#3B2417" stroke-width="5" fill="#8A5A3C">
<g id="legL"><path id="shinL" d="M150 340H186V430H150Z"/><path id="footL" d="M150 405H186V430C186 440 178 446 168 446H140C132 446 128 440 131 433C134 426 142 422 150 420Z"/></g>
<g id="legR"><path id="shinR" d="M214 340H250V430H214Z"/><path id="footR" d="M214 405H250V420C258 422 266 426 269 433C272 440 268 446 260 446H232C222 446 214 440 214 430Z"/></g>
<g id="armL"><path id="sleeveL" d="M160 262C136 262 110 290 98 330L128 340C140 310 170 290 160 262Z"/><circle id="handL" cx="112" cy="340" r="18"/></g>
<g id="armR"><path id="sleeveR" d="M240 262C264 262 290 290 302 330L272 340C260 310 230 290 240 262Z"/><circle id="handR" cx="288" cy="340" r="18"/></g>
<path id="torso" d="M200 244C246 244 272 280 274 330C276 372 250 398 200 398C150 398 124 372 126 330C128 280 154 244 200 244Z"/>
<g id="head"><path id="skull" d="M200 48C266 48 308 92 308 150C308 214 262 256 200 256C138 256 92 214 92 150C92 92 134 48 200 48Z"/>
<path id="calm" d="M182 210C188 220 212 220 218 210" fill="none"/><path id="happy" d="M180 205H220C216 230 184 230 180 205Z" display="none"/><path id="shocked" d="M190 205H210V230H190Z" display="none"/><path id="sad" d="M182 220C188 210 212 210 218 220" fill="none" display="none"/></g>
</g></svg>`;
