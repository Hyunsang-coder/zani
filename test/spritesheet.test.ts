import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { spritesheet } from "../src/spritesheet.ts";
import { box, built } from "./helpers.ts";

const doc = built(box({
  size: [200, 100],
  parts: [{ id: "dot", shape: { rect: [0, 20, 40, 40] }, fill: "#ff0000" }],
  rig: {},
  motions: {
    bounce: { loop: true, tracks: { "dot.x": [[0, 0], [0.5, 160, "linear"], [1, 0, "linear"]] } },
    exit: { tracks: { "dot.x": [[0, 0], [0.32, 220, "linear"]] } },
  },
}));
const options = { motion: "bounce", width: 100, fps: 4, columns: 3 };

async function decode(png: Buffer) {
  const image = await loadImage(png);
  const ctx = createCanvas(image.width, image.height).getContext("2d");
  ctx.drawImage(image, 0, 0);
  return ctx;
}

test("loops fill transparent cells in row order without a repeated endpoint", async () => {
  const { png, atlas } = spritesheet(doc, options);
  assert.deepEqual(atlas.frames.map(({ x, y, time }) => [x, y, time]), [
    [0, 0, 0], [100, 0, 0.25], [200, 0, 0.5], [0, 50, 0.75],
  ]);
  const ctx = await decode(png);
  assert.deepEqual([ctx.canvas.width, ctx.canvas.height], [300, 100]);
  for (const [x, y] of [[10, 20], [150, 20], [290, 20], [50, 70]]) {
    assert.deepEqual([...ctx.getImageData(x, y, 1, 1).data], [255, 0, 0, 255]);
  }
  assert.equal(ctx.getImageData(0, 0, 1, 1).data[3], 0);
  assert.ok(ctx.getImageData(100, 50, 200, 50).data.every((v) => v === 0));
});

test("changing the grid leaves curved edges in each frame unchanged", async () => {
  const circle = built(box({
    parts: [{ id: "dot", shape: { ellipse: [60, 80, 47, 31] }, fill: "#336699" }],
    rig: {},
    motions: { roll: { loop: true, tracks: { "dot.x": [[0, 0], [0.5, 65], [1, 0]] } } },
  }));
  const render = (columns: number) => decode(spritesheet(circle, { motion: "roll", fps: 5, width: 73, columns }).png);
  const row = await render(5), column = await render(1);
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(row.getImageData(i * 73, 0, 73, 73).data, column.getImageData(0, i * 73, 73, 73).data);
  }
});

test("one-shots include the end pose and clip artwork to its own cell", async () => {
  const { png, atlas } = spritesheet(doc, { ...options, motion: "exit", columns: 4 });
  assert.deepEqual(atlas.frames.map((f) => f.time), [0, 0.25, 0.32]);
  const ctx = await decode(png);
  assert.equal(ctx.getImageData(195, 20, 1, 1).data[3], 255);
  assert.ok(ctx.getImageData(200, 0, 100, 50).data.every((v) => v === 0));
});

test("rejects bad export options before allocating the sheet", () => {
  for (const bad of [{ motion: "missing" }, { fps: 0 }, { fps: 121 }, { columns: 1.5 }, { width: NaN }, { width: 9000 }]) {
    assert.throws(() => spritesheet(doc, { ...options, ...bad }), /motion|fps|columns|width|too large/);
  }
});

test("export writes a PNG and companion atlas without overwriting either file", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zani-sheet-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "test.png"), atlas = join(dir, "test.atlas.json");
  const run = () => spawnSync(process.execPath, ["src/cli.ts", "export", "examples/gami/gami.motion.json",
    "--motion", "hop", "--fps", "10", "--width", "100", "--columns", "3", "-o", out], { encoding: "utf8" });
  writeFileSync(atlas, "keep");
  assert.equal(run().status, 1);
  assert.equal(readFileSync(atlas, "utf8"), "keep");
  assert.ok(!existsSync(out));
  rmSync(atlas);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(readFileSync(atlas, "utf8"));
  assert.equal(data.image, "test.png");
  assert.equal(data.motion, "hop");
  assert.equal(data.fps, 10);
  const png = readFileSync(out);
  const ctx = await decode(png);
  assert.deepEqual([ctx.canvas.width, ctx.canvas.height], [300, data.rows * 110]);
  assert.equal(run().status, 1);
  assert.deepEqual(readFileSync(out), png);
});
