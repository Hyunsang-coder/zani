import { createCanvas, loadImage } from "@napi-rs/canvas";
import type { Canvas, Image } from "@napi-rs/canvas";
import { draw } from "./canvas.ts";
import type { Doc } from "./doc.ts";
import { Player } from "./player.ts";

export const isPicture = (bytes: Buffer) =>
  bytes.subarray(1, 4).toString("latin1") === "PNG" || bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) || (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP");

/** A piece of a picture under a grid whose numbers are the picture's own pixels, to read off where things are. */
export async function measured(bytes: Buffer, width: number, crop?: number[]): Promise<Buffer> {
  const image = await loadImage(bytes);
  const [x, y, w, h] = crop ?? [0, 0, image.width, image.height];
  const scale = width / w;
  const canvas = createCanvas(Math.round(width), Math.round(h * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, -x * scale, -y * scale, image.width * scale, image.height * scale);
  const step = [5, 10, 20, 50, 100, 200, 500].find((s) => s * scale >= 45) ?? 1000;
  ctx.font = "11px Helvetica, Arial, sans-serif";
  const line = (at: number, down: boolean, from: number) => {
    const p = Math.round((at - from) * scale) + 0.5;
    ctx.fillStyle = at % (step * 2) ? "#2f6bff55" : "#ff2f5f88";
    if (down) ctx.fillRect(p, 0, 1, canvas.height);
    else ctx.fillRect(0, p, canvas.width, 1);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#1d2433";
    const place: [number, number] = down ? [p + 2, 11] : [2, p + 11];
    ctx.strokeText(String(at), ...place);
    ctx.fillText(String(at), ...place);
  };
  for (let at = Math.ceil(x / step) * step; at < x + w; at += step) line(at, true, x);
  for (let at = Math.ceil(y / step) * step; at < y + h; at += step) line(at, false, y);
  return canvas.toBuffer("image/png");
}

/** A picture and a drawing made after it, each cut to what is on it and as tall as the other. */
export async function beside(bytes: Buffer, doc: Doc, height: number): Promise<Buffer> {
  const image = await loadImage(bytes);
  const FINE = 2;
  const drawing = createCanvas(doc.size[0] * FINE, doc.size[1] * FINE);
  const ctx = drawing.getContext("2d") as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, drawing.width, drawing.height);
  ctx.scale(FINE, FINE);
  // The shadow on the ground isn't in the picture.
  const shadow = doc.parts.findIndex((p) => p.id === "shadow");
  const player = new Player({ ...doc, layers: [], drives: [] });
  player.alpha.forEach((_, i) => { for (let k = i; k >= 0; k = doc.parts[k].parent) if (k === shadow) player.alpha[i] = 0; });
  draw(ctx, player);
  const pair = [image, drawing].map((of) => ({ of, ...content(of) }));
  const gap = 24;
  const widths = pair.map(({ w, h }) => Math.round((w * height) / h));
  const sheet = createCanvas(widths[0] + widths[1] + gap * 3, height + gap * 2);
  const out = sheet.getContext("2d");
  out.fillStyle = "#ffffff";
  out.fillRect(0, 0, sheet.width, sheet.height);
  pair.forEach(({ of, x, y, w, h }, i) => out.drawImage(of, x, y, w, h, gap + i * (widths[0] + gap), gap, widths[i], height));
  return sheet.toBuffer("image/png");
}

/** Where something differs from the color in the corner. */
function content(of: Image | Canvas) {
  const canvas = createCanvas(of.width, of.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(of, 0, 0);
  const { data } = ctx.getImageData(0, 0, of.width, of.height);
  let [left, top, right, bottom] = [of.width, of.height, -1, -1];
  for (let y = 0; y < of.height; y++) for (let x = 0; x < of.width; x++) {
    const i = (y * of.width + x) * 4;
    if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) + Math.abs(data[i + 3] - data[3]) < 60) continue;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  return right < 0 ? { x: 0, y: 0, w: of.width, h: of.height } : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}
