/** Records what the web player does so the Swift tests can require the same. Run with `npm run fixtures`. */
import { createCanvas } from "@napi-rs/canvas";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { draw } from "../src/canvas.ts";
import type { Doc } from "../src/doc.ts";
import { load } from "../src/file.ts";
import { Player } from "../src/player.ts";
import type { SourcePart } from "../src/source.ts";
import { box, built, figure, gamiText } from "./helpers.ts";

type Step = [tick: number, action: "fire" | "set" | "tap" | "look" | "reduce", name?: string | [number, number], value?: number | string];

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
  format: 1, name: "Switch", size: [120, 72],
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

/** What an app's own graphics need: a line that draws itself, colors that change, and news for the app. */
const graphics = built({
  format: 1, name: "Graphics", size: [200, 200], colors: { idle: "#c5cad6", done: "#34c77b" },
  parts: [
    { id: "disc", shape: { ellipse: [60, 60, 40, 40] }, fill: "$idle" },
    { id: "glow", shape: { ellipse: [60, 60, 20, 20] }, fill: { radial: { center: [60, 60], radius: 20 }, stops: [[0, "#ffffff"], [1, "#ffffff00"]] } },
    { id: "ring", parent: "disc", shape: { ellipse: [60, 60, 48, 48] }, stroke: { color: "$idle", width: 8 } },
    { id: "tick", parent: "disc", shape: "M42 62L55 75L80 47", stroke: { color: "#ffffff", width: 9, cap: "butt" } },
    { id: "frame", shape: "M130 130H180V180H130Z", stroke: { color: "$done", width: 6 } },
  ],
  inputs: { finish: "trigger", again: "trigger", level: 0 },
  motions: {
    wait: { loop: true, essential: true, tracks: { "ring.rotate": [[0, 0], [1, 360, "linear"]], "tick.end": [[0, 0]] } },
    finish: { beats: [
      { pose: { "tick.end": 0 }, for: 0.05, send: "start" },
      { pose: { "disc.fill": "$done", "ring.stroke": "$done", "glow.fill": "#ffee00" }, for: 0.2 },
      { pose: { "tick.end": 1, "disc.x": 6 }, for: 0.3, send: "tick" },
      { pose: { "ring.stroke": "#112233", "tick.start": 0.4 }, for: 0.2 },
    ] },
    rest: { loop: true, tracks: { "disc.x": [[0, 12], [0.4, -12], [0.8, 12]], "tick.end": [[0, 0.5], [0.4, 1], [0.8, 0.5]] } },
  },
  layers: { main: { start: "wait", states: { wait: { motion: "wait", on: { finish: "finish" } }, finish: { motion: "finish", fade: 0.2, on: { again: "rest" } }, rest: { motion: "rest", fade: 0.2 } } } },
  drives: [{ input: "level", move: "ring.end", from: [0, 1], to: [0.4, 1] }, { input: "level", move: "frame.end", from: [0, 1], to: [0.8, 1] }],
});

/** A line without a fill, and a patch that is much larger than the window it shows through. */
const taps = built({
  format: 1, name: "Taps", size: [100, 100],
  parts: [
    { id: "page", pivot: [50, 50], shape: { rect: [0, 0, 100, 100] }, fill: "#dde3ee" },
    { id: "window", parent: "page", shape: { ellipse: [30, 30, 20, 20] }, fill: "#ffffff" },
    { id: "patch", parent: "window", clip: "window", shape: { rect: [5, 5, 90, 60] }, fill: "#ff9a62" },
    { id: "cord", parent: "page", pivot: [20, 80], shape: "M20 80C40 60 60 100 80 80", stroke: { color: "#5b392b", width: 12 } },
  ],
  motions: { still: { tracks: { "page.scale": [[0, 1]] } }, page: { tracks: { "page.scale": [[0, 0.9]] } }, patch: { tracks: { "patch.x": [[0, 12]] } }, cord: { tracks: { "cord.scale": [[0, 0.5]] } } },
  inputs: { page: "trigger", patch: "trigger", cord: "trigger" },
  layers: { main: { start: "still", on: { page: "page", patch: "patch", cord: "cord" }, states: { still: { motion: "still" }, page: { motion: "page", fade: 0 }, patch: { motion: "patch", fade: 0 }, cord: { motion: "cord", fade: 0 } } } },
  taps: { page: "page", window: "patch", cord: "cord" },
});

/** Taps that flip a switch and set a number, which the app has to hear about. */
const controls = built({
  format: 1, name: "Controls", size: [120, 60],
  parts: [
    { id: "lamp", shape: { ellipse: [20, 30, 14, 14] }, fill: "#c5cad6" },
    { id: "low", shape: { rect: [44, 16, 28, 28] }, fill: "#7a8cff" },
    { id: "high", shape: { rect: [80, 16, 28, 28] }, fill: "#2747c9" },
  ],
  motions: { off: { tracks: { "lamp.scale": [[0, 1]] } }, on: { tracks: { "lamp.fill": [[0, "#ffb300"]] } } },
  inputs: { on: false, level: 0.5 },
  layers: { lamp: { start: "off", states: { off: { motion: "off", when: [{ input: "on", is: true, to: "on" }] }, on: { motion: "on", when: [{ input: "on", is: false, to: "off" }] } } } },
  drives: [{ input: "level", move: "lamp.scale", from: [0, 1], to: [0.4, 1.3] }],
  taps: { lamp: "on", low: { level: 0 }, high: { level: 1, on: true } },
});

/** Parts on their way along lines: round and round, out and back, on the other side, past the end, and by hand. */
const routes = built({
  format: 1, name: "Routes", size: [200, 160], axis: 100,
  parts: [
    { id: "plane", shape: "M12 120L-8 112L-3 120L-8 128Z", pivot: [0, 120], offset: [20, 0], route: { path: "M0 120C40 120 60 90 60 60S30 20 20 50S60 130 150 70", turn: true }, fill: "#2747c9" },
    { id: "tail", parent: "plane", shape: { rect: [-24, 118, 16, 4, 2] }, pivot: [-8, 120], tip: [-24, 120], rotate: 25, fill: "#e08a00", jiggle: true },
    { id: "dot1", shape: { ellipse: [150, 20, 5, 5] }, route: { path: { ellipse: [150, 45, 25, 25] } }, fill: "#5b6275" },
    { id: "dot2", shape: { ellipse: [150, 20, 5, 5] }, route: { path: { ellipse: [150, 45, 25, 25] } }, fill: "#5b6275" },
    { id: "legL", mirror: "twin", shape: { rect: [84, 130, 8, 14] }, pivot: [88, 130], rotate: -30, route: { path: "M88 130Q60 130 60 150", turn: true }, fill: "#1f8f55" },
    { id: "head", shape: { ellipse: [20, 150, 6, 6] }, route: { path: "M20 150H80" }, fill: "#c62536" },
  ],
  inputs: { go: "trigger", back: "trigger", level: 0 },
  motions: {
    orbit: { loop: true, stagger: 0.12, beats: [{ pose: { "dot#.travel": 1 }, for: 0.8, ease: "linear" }] },
    rest: { tracks: { "plane.travel": [[0, 0]] } },
    fly: { beats: [{ pose: { "plane.travel": 1, "leg*.travel": 1 }, for: 0.7, ease: "overshoot" }, { do: "settle", for: 0.3, at: 0.9 }] },
  },
  layers: {
    dots: { start: "orbit", states: { orbit: { motion: "orbit" } } },
    main: { start: "rest", on: { go: "fly", back: "rest" }, states: { rest: { motion: "rest", fade: 0.3 }, fly: { motion: "fly" } } },
  },
  drives: [{ input: "level", move: "head.travel", from: [0, 1], to: [0, 1] }],
});

/** Dashes on curves, on pieces of lines and on a line that grows, a window that everything in a group is seen through, and a line squashed flat. */
const lines = built({
  format: 1, name: "Lines", size: [200, 160],
  parts: [
    { id: "sky", shape: { rect: [10, 10, 180, 90, 24] }, fill: "#dfe9ff" },
    { id: "scene", clip: "sky", pivot: [100, 55] },
    { id: "hill", parent: "scene", shape: { ellipse: [40, 100, 60, 40] }, fill: "#74c48b" },
    { id: "sun", parent: "scene", shape: { ellipse: [170, 20, 26, 26] }, fill: "#ffc93c" },
    { id: "ray", parent: "sun", clip: "hill", shape: { rect: [60, 60, 60, 60] }, fill: "#e08a00" },
    { id: "road", parent: "scene", shape: "M0 80C40 80 60 40 100 40S150 90 210 60", stroke: { color: "#4a5270", width: 14 } },
    { id: "lane", parent: "scene", shape: "M0 80C40 80 60 40 100 40S150 90 210 60", stroke: { color: "#ffffff", width: 3, dash: [10, 7] } },
    { id: "trail", shape: "M20 130C50 110 70 150 100 130M110 120H180V150", stroke: { color: "#2747c9", width: 5, dash: [12, 6, 2, 6] } },
    { id: "dots", pivot: [150, 134], shape: { ellipse: [140, 136, 9, 9] }, stroke: { color: "#c62536", width: 4, cap: "round", dash: [0, 8] } },
  ],
  inputs: { go: "trigger", far: "trigger" },
  motions: {
    rest: { tracks: { "trail.end": [[0, 0.4]] } },
    go: { beats: [{ pose: { "trail.end": 1, "trail.start": 0.3, "lane.start": 0.2, "scene.x": -30, "dots.scale": 1.6 }, for: 0.5, ease: "linear" }] },
    far: { beats: [{ pose: { "trail.start": 0.8, "sun.x": -90, "sun.y": 50, "dots.scaleY": 0 }, for: 0.3 }] },
  },
  layers: { main: { start: "rest", states: { rest: { motion: "rest", on: { go: "go" } }, go: { motion: "go", on: { far: "far" } }, far: { motion: "far" } } } },
  taps: { scene: "far" },
});

/** Words from the app, a number that a motion counts, one that an input drives and one shown as it is. */
const words = built({
  format: 1, name: "Words", size: [200, 120],
  parts: [
    { id: "card", shape: { rect: [10, 10, 180, 100, 16] }, fill: "#ffffff" },
    { id: "label", parent: "card", text: { value: "{label}!", at: [100, 34], size: 18, width: 150 }, fill: "#1d2433" },
    { id: "count", parent: "card", text: { value: "+{number}", at: [100, 64], size: 30, weight: 800 }, fill: "#c62536", opacity: 0 },
    { id: "share", text: { value: "{number}%", at: [20, 96], size: 12, align: "left", decimals: 1 }, fill: "#4a5270" },
    { id: "lives", text: { value: "x{lives}", at: [180, 96], size: 12, align: "right", max: 9, zero: false }, fill: "#4a5270" },
  ],
  inputs: { label: "Level up", lives: 3, done: 0, earn: "trigger" },
  motions: { earn: { beats: [{ pose: { "count.opacity": 1 }, for: 0.1 }, { pose: { "count.number": 50, "card.scale": 1.1 }, for: 0.5 }, { do: "settle" }] } },
  layers: { main: { start: "rest", states: { rest: { on: { earn: "earn" } }, earn: { motion: "earn", then: "rest" } } } },
  drives: [{ input: "done", move: "share.number", from: [0, 1], to: [0, 100] }],
});

/** Opened on the third tab, and later sent across at once with something hanging on. */
const opened = built({
  format: 1, name: "Opened", size: [160, 60],
  parts: [
    { id: "mark", shape: { rect: [6, 6, 40, 30, 8] }, fill: "#2747c9" },
    { id: "tag", parent: "mark", pivot: [26, 30], tip: [26, 52], shape: { rect: [23, 30, 6, 22, 3] }, fill: "#e08a00", jiggle: true },
    { id: "bar", shape: { rect: [10, 54, 140, 4] }, pivot: [10, 56], fill: "#1f8f55" },
  ],
  inputs: { tab: 1, level: 0 },
  motions: { at1: { tracks: { "mark.x": [[0, 0]] } }, at2: { tracks: { "mark.x": [[0, 52]] } }, at3: { beats: [{ pose: { "mark.x": 104 }, for: 0.4, send: "third" }] } },
  layers: { mark: { start: "at1", when: [1, 2, 3].map((is) => ({ input: "tab", is, to: `at${is}` })), states: { at1: { motion: "at1", fade: 0 }, at2: { motion: "at2", fade: 0.3 }, at3: { motion: "at3", fade: 0.3 } } } },
  drives: [{ input: "level", move: "bar.scaleX", from: [0, 1], to: [0, 1], smooth: 0.4 }],
});

/** A bell that rings when its number goes up, with a badge that has a range of numbers for each width. */
const bell = built({
  format: 1, name: "Bell", size: [120, 120],
  parts: [
    { id: "bell", pivot: [56, 24], shape: "M56 24C36 24 32 44 32 60L24 84H88L80 60C80 44 76 24 56 24Z", fill: "#2f3850" },
    { id: "badge", pivot: [84, 34], shape: { rect: [70, 20, 28, 28, 14] }, fill: "#d92d3a" },
    { id: "wide", parent: "badge", shape: { rect: [62, 20, 44, 28, 14] }, fill: "#d92d3a", opacity: 0 },
  ],
  inputs: { unread: 0 },
  motions: { ring: { beats: [{ do: "shake", part: "bell", for: 0.6, angle: 16, send: "ring" }] }, none: { tracks: { "badge.scale": [[0, 0]] } }, wide: { tracks: { "wide.opacity": [[0, 1]] } } },
  layers: {
    bell: { start: "still", when: [{ input: "unread", rises: true, to: "ring" }], states: { still: {}, ring: { motion: "ring", then: "still" } } },
    badge: { start: "none", when: [{ input: "unread", above: 9, below: 100, to: "wide" }, { input: "unread", above: 0, to: "round" }, { input: "unread", is: 0, to: "none" }], states: { none: { motion: "none" }, round: {}, wide: { motion: "wide" } } },
  },
  taps: { bell: { unread: 0 } },
});

/** Bars that grow in turn to what the app has set, their total, and a choice among them. */
const chart = built({
  format: 1, name: "Chart", size: [160, 120], colors: { quiet: "#aab4d4", today: "#2747c9" },
  parts: [
    ...[1, 2, 3].flatMap((n) => [
      { id: `col${n}`, pivot: [40 * n, 110] as [number, number] },
      { id: `bar${n}`, parent: `col${n}`, pivot: [40 * n, 110] as [number, number], shape: { rect: [40 * n - 10, 30, 20, 80] }, fill: "$quiet" },
      { id: `cap${n}`, parent: `col${n}`, shape: { ellipse: [40 * n, 106, 5, 3] }, fill: "$today" },
    ] as SourcePart[]),
    { id: "total", shape: "M10 12H150", stroke: { color: "$today", width: 6 } },
  ],
  inputs: { day1: 20, day2: 0, day3: 0, today: 1, show: "trigger" },
  motions: { away: { tracks: { "col#.driven": [[0, 0]], "total.driven": [[0, 0]] } }, intro: { beats: [{ do: "count", part: "col#", for: 0.4, stagger: 0.15, ease: "overshoot" }, { do: "count", part: "total", at: 0, for: 0.7 }] } },
  layers: { main: { start: "away", on: { show: "intro" }, states: { away: { motion: "away", fade: 0.2 }, intro: { motion: "intro" } } } },
  drives: [
    { input: "day#", move: "bar#.scaleY", from: [0, 100], to: [0, 1] },
    { input: "day#", move: "cap#.y", from: [0, 100], to: [0, -80] },
    { input: "day#", move: "total.end", from: [0, 100], to: [0, 0.33] },
    { input: "today", is: "#", move: "bar#.fill", to: ["$quiet", "$today"] },
  ],
});

/** A box that shuts the way it opened, faster and from wherever it is, beside a belt that stops and goes on. */
export const rewound = built({
  format: 1, name: "Rewound", size: [160, 120],
  parts: [
    { id: "card", pivot: [50, 80], shape: { rect: [30, 40, 40, 50, 4] }, fill: "#ffe9b8" },
    { id: "box", shape: { rect: [20, 60, 60, 50, 6] }, fill: "#5a4be0" },
    { id: "lid", pivot: [20, 60], shape: { rect: [16, 48, 68, 14, 4] }, fill: "#7465f5" },
    { id: "belt", shape: "M100 100H160M100 80H160", stroke: { color: "#4a5270", width: 6, dash: [10, 10] } },
  ],
  inputs: { open: false, going: true },
  motions: {
    open: { beats: [{ do: "hold", for: 0.1, send: "creak" }, { pose: { "lid.rotate": -110 }, for: 0.3, ease: "overshoot", send: "up" }, { pose: { "card.y": -34 }, for: 0.4 }] },
    belt: { loop: true, beats: [{ do: "drift", part: "belt", angle: 180, distance: 20, for: 0.5 }] },
  },
  layers: {
    box: { start: "shut", when: [{ input: "open", is: true, to: "open" }], states: { shut: {}, open: { motion: "open", when: [{ input: "open", is: false, to: "closing" }] }, closing: { motion: "open", speed: -1.5, then: "shut" } } },
    belt: { start: "going", states: { going: { motion: "belt", when: [{ input: "going", is: false, to: "halt" }] }, halt: { motion: "belt", speed: 0, fade: 0.3, when: [{ input: "going", is: true, to: "going" }] } } },
  },
});

/** A plant that goes through its stages one after another, also when the app sets the last one at once. */
export const stages = built({
  format: 1, name: "Stages", size: [160, 120],
  parts: [
    { id: "stem", pivot: [40, 110], shape: { rect: [36, 40, 8, 70] }, fill: "#1f8f55" },
    { id: "bloom", pivot: [40, 36], shape: { ellipse: [40, 36, 18, 18] }, fill: "#c62536" },
    { id: "chosen", shape: { rect: [90, 90, 30, 20, 4] }, fill: "#aab4d4" },
    { id: "grown", text: { value: "{progress}%", at: [120, 40], size: 18 }, fill: "#1d2433" },
  ],
  inputs: { progress: { value: 0, smooth: 0.8 } },
  motions: { shut: { tracks: { "bloom.scale": [[0, 0]] } }, open: { beats: [{ do: "pop", part: "bloom", for: 0.3, send: "bloom" }] } },
  layers: { bloom: { start: "shut", when: [{ input: "progress", above: 70, to: "open" }, { input: "progress", below: 1, to: "shut" }], states: { shut: { motion: "shut", fade: 0.2 }, open: { motion: "open" } } } },
  drives: [
    { input: "progress", move: "stem.scaleY", from: [0, 70], to: [0, 1] },
    { input: "progress", is: 100, move: "chosen.fill", to: ["#aab4d4", "#2747c9"] },
  ],
});

/** Heads that turn: one that is a group, and one that is a shape itself. */
const turned = built({
  format: 1, name: "Turned", size: [200, 200],
  parts: [
    { id: "body", pivot: [70, 180] },
    { id: "head", parent: "body", pivot: [70, 150], turn: { ball: [70, 90, 50, 50], skull: "skull" } },
    { id: "ear", parent: "head", depth: -0.2, pivot: [40, 60], shape: "M30 70L30 20L60 50Z", fill: "#aa5522", jiggle: true },
    { id: "skull", parent: "head", shape: "M70 45C100 45 118 70 118 95C118 125 95 138 70 138C45 138 22 125 22 95C22 70 40 45 70 45Z", fill: "#ee8844" },
    { id: "face", parent: "head", pivot: [70, 100] },
    { id: "eyes", parent: "face", shape: "M46 90A6 9 0 1 0 58 90A6 9 0 1 0 46 90ZM82 90A6 9 0 1 0 94 90A6 9 0 1 0 82 90Z", fill: "#222222" },
    { id: "nose", parent: "face", depth: 1.3, pivot: [70, 105], shape: { ellipse: [70, 108, 7, 5] }, fill: "#222222" },
    { id: "lock", parent: "head", hose: { path: "M80 50C70 60 72 70 60 74", width: 6 }, fill: "#aa5522" },
    { id: "ball", turn: { ball: [160, 100, 30, 30], by: [12, 10] }, shape: { ellipse: [160, 100, 30, 30] }, fill: "#3366cc", morphs: { flat: { ellipse: [160, 110, 32, 20] } } },
    { id: "spot", parent: "ball", shape: { ellipse: [165, 95, 8, 8] }, fill: "#ffffff" },
  ],
  inputs: { lookX: 0, lookY: 0, blink: "trigger" },
  motions: {
    idle: { loop: true, alternate: true, beats: [{ pose: { "head.turnX": 0.4, "ball.turnY": 1, "ball.flat": 0.5 }, for: 0.5 }, { pose: { "head.turnX": 0, "ball.turnY": 0, "ball.flat": 0 }, for: 0.5 }] },
    blink: { tracks: { "eyes.scaleY": [[0, 1], [0.1, 0.1], [0.3, 0.1], [0.4, 1]] } },
  },
  layers: { main: { start: "idle", states: { idle: { motion: "idle" } } }, eyes: { start: "open", states: { open: { on: { blink: "blink" } }, blink: { motion: "blink", then: "open" } } } },
  drives: (["X", "Y"] as const).flatMap((axis) => ["head", "ball"].map((part) => ({ input: `look${axis}`, move: `${part}.turn${axis}`, from: [-1, 1] as [number, number], to: [-1, 1] as [number, number] }))),
});

/** Four legs on hidden bones, the hind ones with a heel, and one in front without a joint, whose edges lie under them. */
const fourLegs: SourcePart[] = [
  { id: "root", pivot: [110, 150] },
  { id: "body", parent: "root", pivot: [110, 130] },
  { id: "hips", parent: "body", pivot: [110, 70], tip: [70, 80] },
  { id: "chest", parent: "body", pivot: [110, 70], tip: [160, 60] },
  ...(["Far", "Near"] as const).flatMap((side, k): SourcePart[] => [
    { id: `hind${side}Bones`, parent: "hips", limb: { from: [70 + k * 8, 84], to: `hind${side}Hock`, bend: 1, slack: 0.05 } },
    { id: `fore${side}Bones`, parent: "chest", limb: { from: [150 + k * 8, 84], to: `fore${side}Paw`, ...(k ? { bend: 1, slack: 0.02 } : { bend: 0 }) } },
    { id: `hind${side}Heel`, parent: `hind${side}Paw`, pivot: [66 + k * 8, 142], tip: [62 + k * 8, 116] },
    { id: `hind${side}Hock`, parent: `hind${side}Heel`, pivot: [62 + k * 8, 116] },
    { id: `hind${side}Leg`, parent: "hips", shape: { rect: [60 + k * 8, 72, 16, 72, 7] }, fill: "#cb741d", ...(k ? { stroke: { color: "#451a03", width: 4 }, edge: `hind${side}Leg` } : {}), bones: [`hind${side}Bones:upper`, `hind${side}Bones:lower`, `hind${side}Heel`] },
    { id: `fore${side}Leg`, parent: "chest", shape: `M${142 + k * 8} 76H${158 + k * 8}V144H${142 + k * 8}Z`, fill: "#cb741d", bones: [...(k ? [] : ["chest"]), `fore${side}Bones:upper`, `fore${side}Bones:lower`] },
    ...(k ? [{ id: "line", parent: "chest", edge: "foreNearLeg", shape: "M150 76V144M166 76V144", stroke: { color: "#451a03", width: 4 }, bones: ["foreNearBones:upper", "foreNearBones:lower"] }] : []),
    { id: `hind${side}Paw`, parent: "root", pivot: [66 + k * 8, 142], shape: { rect: [58 + k * 8, 138, 26, 12, 5] }, fill: "#ffe6b5" },
    { id: `fore${side}Paw`, parent: "root", pivot: [150 + k * 8, 142], shape: { rect: [142 + k * 8, 138, 26, 12, 5] }, fill: "#ffe6b5" },
  ]),
  { id: "torso", parent: "body", shape: { rect: [56, 48, 120, 46, 22] }, fill: "#cb741d", bones: ["hips", "chest"] },
];
const animal = built({
  format: 1, name: "Animal", size: [240, 160], parts: fourLegs,
  inputs: { going: 0 },
  motions: { walk: { loop: true, beats: [{ do: "walk", for: 1 }] }, run: { loop: true, beats: [{ do: "run", for: 0.5 }] }, still: { beats: [{ pose: { "body.y": 0 } }] } },
  layers: { main: { start: "still", when: [{ input: "going", is: 0, to: "still" }, { input: "going", is: 1, to: "walk" }, { input: "going", is: 2, to: "run" }], states: { still: { motion: "still", fade: 0.2 }, walk: { motion: "walk", fade: 0.2 }, run: { motion: "run", fade: 0.2 } } } },
});

/** The same animal, which takes first and last steps, on a ground that goes by the state it is in. */
export const stopped = built({
  format: 1, name: "Stopped", size: [240, 160],
  parts: [{ id: "ground", shape: "M0 156H480", stroke: { color: "#4a5270", width: 6, dash: [12, 12] } }, ...fourLegs],
  inputs: { walking: false, halt: "trigger" },
  motions: {
    walk: { loop: true, beats: [{ do: "walk", for: 1, distance: 96 }] }, still: { beats: [{ pose: { "body.y": 0 } }] },
    off: { beats: [{ do: "start", send: "start" }] },
    near: { beats: [{ do: "stop", foot: "foreNearPaw", send: "stop" }] }, far: { beats: [{ do: "stop", after: "walk", foot: "hindFarPaw", send: "stop" }] },
    ground: { loop: true, beats: [{ do: "drift", part: "ground", angle: 180, distance: 24, for: 0.25 }] },
  },
  layers: {
    ground: {
      start: "halt",
      when: [["still", "halt"], ["off", "going"], ["walk", "going"], ["near", "slow"], ["far", "slow"]].map(([state, to]) => ({ input: `body.${state}`, is: true, to })),
      states: { halt: { motion: "ground", speed: 0, fade: 0.05 }, going: { motion: "ground", fade: 0.4 }, slow: { motion: "ground", speed: 0, fade: 0.5 } },
    },
    body: { start: "walk", states: {
      still: { motion: "still", when: [{ input: "walking", is: true, to: "off" }] }, off: { motion: "off", then: "walk", fade: 0.2 },
      walk: { motion: "walk", fade: 0.2, on: { halt: "still" }, when: [{ input: "walking", is: false, at: "foreNearPaw", to: "near" }, { input: "walking", is: false, at: "hindFarPaw", to: "far" }] },
      near: { motion: "near", then: "still", fade: 0.3 }, far: { motion: "far", then: "still", fade: 0.3 },
    } },
  },
});

const cases: { name: string; doc: Doc; inputs?: Record<string, number>; texts?: Record<string, string>; steps: Step[] }[] = [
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
  {
    name: "graphics", doc: graphics,
    steps: [[20, "look"], [30, "set", "level", 0.7], [40, "fire", "finish"], [50, "look"], [70, "look"], [90, "look"], [140, "look"], [141, "reduce"], [145, "look"], [150, "fire", "again"], [153, "look"], [170, "look"]],
  },
  {
    name: "status", doc: load(readFileSync(new URL("../examples/ui/status.motion.json", import.meta.url), "utf8")).doc!,
    steps: [[36, "fire", "fail"], [58, "look"], [70, "look"], [96, "look"], [120, "fire", "succeed"], [150, "look"], [200, "look"]],
  },
  {
    name: "figure", doc: built(figure()),
    steps: [[30, "look"], [40, "fire", "cheer"], [42, "look"], [90, "look"], [130, "look"], [150, "fire", "cheer"], [165, "look"], [330, "look"]],
  },
  {
    name: "taps", doc: taps,
    steps: [[2, "tap", [30, 30]], [4, "look"], [10, "tap", [75, 45]], [12, "look"], [20, "tap", [50, 78]], [22, "look"], [30, "tap", [70, 84]], [32, "look"]],
  },
  {
    name: "controls", doc: controls,
    steps: [[2, "tap", [20, 30]], [10, "look"], [12, "tap", [60, 30]], [40, "look"], [42, "tap", [20, 30]], [60, "tap", [90, 30]], [61, "tap", [90, 30]], [90, "look"]],
  },
  {
    name: "routes", doc: routes,
    steps: [[7, "look"], [20, "fire", "go"], [21, "set", "level", 0.6], [48, "look"], [80, "look"], [104, "look"], [112, "fire", "back"], [120, "look"], [200, "look"], [210, "fire", "go"], [230, "reduce"], [240, "look"]],
  },
  {
    name: "lines", doc: lines,
    steps: [[1, "look"], [10, "fire", "go"], [35, "look"], [80, "look"], [81, "tap", [30, 90]], [125, "look"]],
  },
  {
    name: "words", doc: words, inputs: { lives: 2 }, texts: { label: "레벨 업" },
    steps: [[0, "look"], [5, "fire", "earn"], [6, "set", "done", 0.456], [40, "look"], [41, "set", "label", "Done"], [90, "look"], [150, "look"], [160, "fire", "earn"], [170, "look"], [171, "set", "lives", 12], [175, "reduce"], [176, "fire", "earn"], [180, "look"], [181, "set", "lives", 4], [182, "set", "lives", 0], [183, "look"]],
  },
  {
    name: "opened", doc: opened, inputs: { tab: 3, level: 0.7 },
    steps: [[0, "look"], [20, "look"], [21, "set", "tab", 2], [34, "look"], [60, "set", "tab", 1], [64, "look"], [90, "set", "tab", 3], [120, "look"]],
  },
  {
    name: "bell", doc: bell, inputs: { unread: 4 },
    steps: [[2, "look"], [5, "set", "unread", 12], [14, "look"], [20, "set", "unread", 13], [30, "look"], [110, "set", "unread", 7], [130, "look"], [131, "tap", [56, 60]], [150, "look"]],
  },
  {
    name: "chart", doc: chart, inputs: { today: 2 },
    steps: [[1, "look"], [5, "set", "day2", 90], [5, "set", "day3", 40], [6, "fire", "show"], [30, "look"], [60, "look"], [110, "look"], [111, "set", "today", 3], [111, "set", "day1", 70], [120, "look"], [160, "reduce"], [161, "set", "day2", 10], [161, "set", "today", 1], [166, "look"]],
  },
  {
    name: "rewound", doc: rewound,
    steps: [[5, "set", "open", 1], [40, "look"], [44, "set", "open", 0], [50, "look"], [60, "set", "open", 1], [70, "look"], [75, "set", "going", 0], [80, "look"], [120, "look"], [130, "set", "open", 0], [150, "set", "going", 1], [170, "look"], [230, "look"], [231, "set", "open", 1], [330, "look"], [331, "reduce"], [332, "set", "open", 0], [360, "look"]],
  },
  {
    name: "stages", doc: stages, inputs: { progress: 20 },
    steps: [[1, "look"], [5, "set", "progress", 100], [20, "look"], [60, "look"], [110, "look"], [200, "set", "progress", 0], [240, "look"], [600, "look"], [601, "reduce"], [602, "set", "progress", 100], [604, "look"]],
  },
  {
    name: "turned", doc: turned,
    steps: [[1, "look"], [5, "set", "lookX", 1], [30, "look"], [60, "look"], [61, "set", "lookY", -1], [90, "fire", "blink"], [110, "look"], [130, "set", "lookX", -0.5], [200, "look"]],
  },
  {
    name: "animal", doc: animal,
    steps: [[1, "look"], [5, "set", "going", 1], [50, "look"], [80, "look"], [120, "set", "going", 2], [130, "look"], [160, "look"], [170, "look"], [200, "set", "going", 0], [212, "look"], [260, "look"]],
  },
  {
    name: "stopped", doc: stopped, inputs: { walking: 1 },
    steps: [[1, "look"], [100, "set", "walking", 0], [130, "look"], [160, "look"], [200, "look"], [240, "look"], [270, "set", "walking", 1], [285, "look"], [300, "look"], [330, "look"], [365, "look"], [385, "set", "walking", 0], [390, "fire", "halt"], [394, "look"], [440, "look"]],
  },
];

const round = (v: number) => Number(v.toFixed(4)) + 0;

export function makeFixtures(): Map<string, string | Buffer> {
  const files = new Map<string, string | Buffer>();
  for (const { name, doc, inputs, texts, steps } of cases) {
    const player = new Player(doc, { ...inputs, ...texts });
    const looks: object[] = [];
    const events: string[] = [];
    player.onEvent = (event) => events.push(`${event} ${player.ticks}`);
    player.onChange = (input, now) => events.push(`${input}=${now.toFixed(1)} ${player.ticks}`);
    for (const [tick, action, argument, value] of steps) {
      while (player.ticks < tick) player.step();
      if (action === "fire") player.fire(argument as string);
      else if (action === "set") player.set(argument as string, value!);
      else if (action === "reduce") player.reduced = true;
      else if (action === "tap") player.tap(...(argument as [number, number]));
      else {
        looks.push({ tick, states: player.states, alpha: [...player.alpha].map(round), outlines: doc.parts.map((_, i) => player.outline(i).map((c) => c.map(round))), words: doc.parts.some((p) => p.text) ? doc.parts.map((p, i) => (p.text ? player.words(i) : "")) : undefined });
        // The two platforms write in fonts of their own, so there is no picture to compare.
        if (doc.parts.some((p) => p.text)) continue;
        const canvas = createCanvas(doc.size[0], doc.size[1]);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        draw(ctx as unknown as CanvasRenderingContext2D, player);
        files.set(`${name}-${tick}.png`, canvas.toBuffer("image/png"));
      }
    }
    files.set(`${name}.json`, JSON.stringify(doc));
    files.set(`${name}.expected.json`, JSON.stringify({ inputs, texts, steps: steps.map(([tick, action, argument, value]) => ({ tick, action, name: typeof argument === "string" ? argument : undefined, at: Array.isArray(argument) ? argument : undefined, value })), looks, events }));
  }
  return files;
}

export const fixtureFolder = fileURLToPath(new URL("../swift/Tests/ZaniTests/Fixtures/", import.meta.url));

/** What both example apps play. */
export const compiledExample = fileURLToPath(new URL("../examples/gami/gami.compiled.json", import.meta.url));

if (import.meta.main) {
  mkdirSync(fixtureFolder, { recursive: true });
  const files = makeFixtures();
  for (const [name, content] of files) writeFileSync(fixtureFolder + name, content);
  writeFileSync(compiledExample, files.get("gami.json")!);
}
