import { createCanvas } from "@napi-rs/canvas";
import { draw } from "./canvas.ts";
import type { Event } from "./checks.ts";
import type { Doc } from "./doc.ts";
import { Player, TICK } from "./player.ts";

export interface FilmOptions {
  from: number;
  to: number;
  frames: number;
  /** Inputs to send, in time order. A value sets an input. No value fires a trigger. */
  events: (Event | [at: number, tap: [x: number, y: number]])[];
  /** Parts whose path is drawn as dots, one per 1/60 s: spacing shows speed. */
  trail: string[];
  /** Width of one frame in pixels. */
  width: number;
  /** What the app gives it to open with. */
  inputs?: Record<string, number | string>;
  /** What to draw it on. Default: white. */
  back?: string;
  /** Shows what people who ask for reduced motion get. */
  reduced?: boolean;
  /** What to say on the first frame. */
  opening?: string[];
  /** The piece of the canvas to show: x, y, width and height. Default: all of it. */
  crop?: number[];
}

const INK = "#1d2433";
const TRAILS = ["#e0245e", "#1a6dff", "#0b8f57", "#b35c00"];

/** Plays up to a time, and sends the inputs that are due on the way. */
export function runner(player: Player, due: FilmOptions["events"], onTap = (_hit: number, tap: () => boolean): void => void tap()) {
  const events = [...due];
  return (until: number, visit?: () => void) => {
    while (player.ticks * TICK < until - TICK / 2) {
      while (events.length && events[0][0] <= player.ticks * TICK + 1e-9) {
        const [, name, value] = events.shift()!;
        if (typeof name !== "string") {
          onTap(player.partAt(...name), () => player.tap(...name));
        } else if (value === undefined) player.fire(name);
        else player.set(name, value);
      }
      player.step();
      visit?.();
    }
  };
}

/** Renders evenly spaced frames into one labelled sheet, so that motion can be judged from a single image. */
export function film(doc: Doc, options: FilmOptions): Buffer {
  const { from, to, frames, trail, width } = options;
  const player = new Player(doc, options.inputs);
  player.reduced = options.reduced ?? false;
  // Named on the first frame after they were sent.
  let sent = [...(options.opening ?? [])];
  player.onEvent = (name) => sent.push(`sends ${name} at ${(player.ticks * TICK).toFixed(2)}s`);
  player.onChange = (input, value) => sent.push(`sets ${input} to ${value}`);
  const run = runner(player, options.events, (hit, tap) => {
    const said = sent.length;
    const landed = tap();
    sent.splice(said, 0, `tap on ${hit < 0 ? "nothing" : `"${doc.parts[hit].id}"${landed ? "" : ", which has no tap"}`}`);
  });

  const tracked = trail.map((id) => doc.parts.findIndex((p) => p.id === id));
  const dots: number[][] = tracked.map(() => []);
  const [left, top, wide, high] = options.crop ?? [0, 0, ...doc.size];
  const scale = width / wide;
  // Those that can only do one thing, such as clouds that drift, say nothing by their state.
  const telling = doc.layers.flatMap((layer, i) => (layer.states.length > 1 || doc.layers.length === 1 ? [i] : []));
  const head = options.events.length || sent.length || doc.motions.some((m) => m.events) ? 42 : 26;
  const [cellW, cellH] = [width, Math.round(high * scale) + head];
  const columns = Math.min(frames, 6);
  const gap = 6;
  const sheet = createCanvas(columns * (cellW + gap) + gap, Math.ceil(frames / columns) * (cellH + gap) + gap);
  const ctx = sheet.getContext("2d") as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#c9ced8";
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  run(from);
  for (let n = 0; n < frames; n++) {
    const time = frames === 1 ? from : from + ((to - from) * n) / (frames - 1);
    run(time, () => {
      if (player.ticks % 2 === 0) tracked.forEach((i, t) => dots[t].push(player.world[i * 6 + 4], player.world[i * 6 + 5]));
    });
    const x = gap + (n % columns) * (cellW + gap);
    const y = gap + Math.floor(n / columns) * (cellH + gap);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cellW, cellH);
    ctx.clip();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, cellW, cellH);
    ctx.fillStyle = INK;
    ctx.font = "600 13px Helvetica, Arial, sans-serif";
    ctx.fillText(`${time.toFixed(2)}s`, x + 7, y + 17);
    ctx.font = "12px Helvetica, Arial, sans-serif";
    const states = (of: number[]) => of.map((i) => (doc.layers.length > 1 ? `${doc.layers[i].id}: ${player.states[i]}` : player.states[i])).join(" · ");
    // Too much to read says only what isn't as it was to begin with.
    const all = states(telling);
    ctx.fillText(ctx.measureText(all).width <= cellW - 58 ? all : states(telling.filter((i) => player.states[i] !== doc.layers[i].states[doc.layers[i].start].id)), x + 52, y + 17, cellW - 58);
    if (sent.length) {
      ctx.fillStyle = "#b3261e";
      ctx.fillText(sent.join(", "), x + 7, y + 34, cellW - 14);
      sent = [];
    }
    ctx.translate(x, y + head);
    ctx.beginPath();
    ctx.rect(0, 0, cellW, cellH - head);
    ctx.clip();
    if (options.back) {
      ctx.fillStyle = options.back;
      ctx.fillRect(0, 0, cellW, cellH - head);
    }
    ctx.scale(scale, scale);
    ctx.translate(-left, -top);
    draw(ctx, player);
    dots.forEach((path, t) => {
      ctx.fillStyle = TRAILS[t % TRAILS.length];
      for (let k = 0; k < path.length; k += 2) {
        ctx.beginPath();
        ctx.arc(path[k], path[k + 1], 1.6 / scale, 0, 7);
        ctx.fill();
      }
    });
    ctx.restore();
  }
  return sheet.toBuffer("image/png");
}
