import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCanvas, LottieAnimation } from "@napi-rs/canvas";
import { draw } from "../src/canvas.ts";
import type { Doc } from "../src/doc.ts";
import { runner } from "../src/film.ts";
import { lottie } from "../src/lottie.ts";
import type { LottieOptions } from "../src/lottie.ts";
import { Player, solo } from "../src/player.ts";
import { box, built, figure, gamiText } from "./helpers.ts";

const play = (doc: Doc, id: string) => solo(doc, doc.motions.findIndex((m) => m.id === id));

/** The largest share of the picture, in percent, that a Lottie player shows in another color than Zani does. */
function apart(doc: Doc, options: LottieOptions): number {
  const animation = LottieAnimation.loadFromData(lottie(doc, options).json);
  const width = 400;
  const height = Math.round((width * doc.size[1]) / doc.size[0]);
  const player = new Player(doc, options.inputs);
  const run = runner(player, options.events);
  let most = 0;
  for (let frame = 0; frame < (options.to - options.from) * 60 - 1; frame += 5) {
    run(options.from + frame / 60);
    const [ours, theirs] = [0, 1].map(() => {
      const ctx = createCanvas(width, height).getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      return ctx;
    });
    ours.scale(width / doc.size[0], width / doc.size[0]);
    draw(ours as unknown as CanvasRenderingContext2D, player);
    animation.seekFrame(frame);
    animation.render(theirs, { x: 0, y: 0, width, height });
    const [a, b] = [ours, theirs].map((ctx) => ctx.getImageData(0, 0, width, height).data);
    let off = 0;
    for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(a[i + k] - b[i + k]) > 60)) off++;
    most = Math.max(most, (off / (width * height)) * 100);
  }
  return most;
}

test("a Lottie file shows characters the way Zani does", () => {
  const gami = built(JSON.parse(gamiText));
  assert.ok(apart(play(gami, "hop"), { from: 0, to: 1.4, events: [] }) < 0.6);
  const person = built(figure());
  assert.ok(apart(play(person, "cheer"), { from: 0, to: 1.2, events: [] }) < 0.6);
  assert.ok(apart(person, { from: 0, to: 2, events: [[0.4, "cheer"]] }) < 0.6);
});

test("lines being drawn, dashes, holes, gradients and squashed shapes come along", () => {
  const doc = built(box({
    parts: [
      { id: "ring", pivot: [100, 100], shape: "M20 20H180V180H20ZM70 70V130H130V70Z" },
      { id: "sky", clip: "ring", pivot: [100, 100], shape: { rect: [0, 0, 200, 200] }, fill: { linear: { from: [0, 0], to: [200, 0] }, stops: [[0, "#ff0000"], [1, "#0000ff80"]] } },
      { id: "way", shape: "M30 40C80 0 120 90 170 40", stroke: { color: "#113311", width: 6, cap: "round", dash: [14, 10] } },
      { id: "coin", pivot: [100, 100], shape: { ellipse: [100, 100, 24, 24] }, fill: "#ffcc00", stroke: { color: "#663300", width: 6 } },
    ],
    rig: {},
    motions: { go: { tracks: {
      "way.end": [[0, 0], [1, 1]], "sky.rotate": [[0, 0], [1, 70]], "ring.scaleY": [[0, 1], [1, 0.7]],
      "coin.scaleX": [[0, 1], [0.5, -1], [1, 1]], "coin.rotate": [[0, 0], [1, 200]], "coin.x": [[0, 0], [0.5, 50, "hold"], [1, 0]],
    } } },
  }));
  assert.ok(apart(play(doc, "go"), { from: 0, to: 1, events: [] }) < 0.8);
});

test("a loop ends on the frame it starts with, and a part nobody sees is left out", () => {
  const doc = built(figure());
  const { json, left } = lottie(play(doc, "idle"), { from: 3, to: 4, events: [], loop: true });
  const file = JSON.parse(json);
  assert.equal(file.op, 60);
  assert.deepEqual(left, []);
  assert.ok(!file.layers.some((l: { nm: string }) => l.nm === "grin"));
  let moving = 0;
  JSON.stringify(file, (_, v) => {
    if (v?.a !== 1) return v;
    moving++;
    assert.deepEqual(v.k.at(-1).s, v.k[0].s);
    assert.equal(v.k.at(-1).t, 60);
    return v;
  });
  assert.ok(moving > 3);
});

test("export writes a Lottie file, says which words are not in it, and overwrites nothing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zani-lottie-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "earn.json");
  const run = (...more: string[]) => spawnSync(process.execPath, ["src/cli.ts", "export", "examples/ui/reward.motion.json", "--format", "lottie", "--motion", "earn", "-o", out, ...more], { encoding: "utf8" });
  assert.match(run("--fps", "30").stderr, /--fps has no meaning/);
  const made = run();
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /Left out the words of total, label, gain/);
  assert.equal(JSON.parse(readFileSync(out, "utf8")).fr, 60);
  assert.equal(run().status, 1);
});
