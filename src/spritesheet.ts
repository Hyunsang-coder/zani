import { createCanvas } from "@napi-rs/canvas";
import { draw } from "./canvas.ts";
import type { Doc } from "./doc.ts";
import { Player, solo, TICK } from "./player.ts";

interface SheetOptions {
  motion: string;
  width: number;
  fps: number;
  columns?: number;
}

/** Sample one motion, keeping the drawing's origin fixed across the grid. */
export function spritesheet(doc: Doc, { motion, width, fps, columns }: SheetOptions) {
  const index = doc.motions.findIndex((m) => m.id === motion);
  if (index < 0) throw new Error(`No motion called "${motion}". It has: ${doc.motions.map((m) => m.id).join(", ")}`);
  for (const [name, value] of Object.entries({ width, fps, columns })) {
    if (value !== undefined && !(Number.isSafeInteger(value) && value > 0)) throw new Error(`--${name} must be a positive integer`);
  }
  if (fps > 1 / TICK) throw new Error(`--fps cannot exceed the player's ${1 / TICK} ticks per second`);

  const { duration, loop } = doc.motions[index];
  const intervals = Math.max(1, Math.ceil(duration * fps - 1e-9));
  // A loop returns to its first pose. A one-shot needs a final pose to hold.
  const count = loop ? intervals : intervals + 1;
  const cols = Math.min(columns ?? Math.ceil(Math.sqrt(count)), count);
  const rows = Math.ceil(count / cols);
  const scale = width / doc.size[0];
  const height = Math.max(1, Math.round(doc.size[1] * scale));
  const w = cols * width, h = rows * height;
  // Bound the native allocation before handing dimensions to the canvas.
  if (!(w <= 16384 && h <= 16384 && w * h <= 4096 * 4096)) {
    throw new Error("Sprite sheet too large. Reduce --width or --fps, or adjust --columns");
  }

  const player = new Player(solo(doc, index));
  const sheet = createCanvas(w, h);
  // Draw at a fixed origin so rasterization is independent of a cell's position.
  const cell = createCanvas(width, height);
  const ctx = cell.getContext("2d");
  const grid = sheet.getContext("2d");
  const frames = [];
  const endTick = Math.ceil(duration / TICK - 1e-9);
  for (let i = 0; i < count; i++) {
    const time = i === intervals ? duration : i / fps;
    const sample = Math.round(time / TICK);
    const tick = loop ? Math.min(sample, endTick - 1) : i === intervals ? endTick : sample;
    while (player.ticks < tick) player.step();
    const x = (i % cols) * width, y = Math.floor(i / cols) * height;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.scale(scale, scale);
    draw(ctx as unknown as CanvasRenderingContext2D, player);
    ctx.restore();
    grid.drawImage(cell, x, y);
    frames.push({ x, y, w: width, h: height, time });
  }
  return {
    png: sheet.toBuffer("image/png"),
    atlas: { motion, fps, duration, loop, columns: cols, rows, frames },
  };
}
