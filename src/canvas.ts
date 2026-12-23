import type { Doc, Paint, Text } from "./doc.ts";
import type { Contour } from "./path.ts";
import type { Player } from "./player.ts";
import { wrap } from "./wrap.ts";

type Context = CanvasRenderingContext2D;

/** Text is set at one size and scaled from there, so that it comes out the same whatever the units of the canvas are. */
const SET = 100;
/** From one line to the next. */
const LINE = 1.25 * SET;

/** Draws the current frame in canvas units. Set the context's transform first to place and scale it. */
export function draw(ctx: Context, player: Player) {
  const { doc, world, alpha } = player;
  doc.parts.forEach((part, i) => {
    if (!(part.paths || part.text) || alpha[i] <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha[i];
    for (const clip of part.clip ?? []) {
      trace(ctx, outline(doc, player, clip));
      ctx.clip(doc.parts[clip].evenOdd ? "evenodd" : "nonzero");
    }
    const o = i * 6;
    if (part.text) {
      const words = player.words(i);
      const { rows, scale, down, first } = set(ctx, part.text, words);
      ctx.transform(world[o], world[o + 1], world[o + 2], world[o + 3], world[o + 4], world[o + 5]);
      ctx.translate(...part.text.at);
      ctx.scale(scale, scale);
      ctx.fillStyle = mix(part.fill!.color!, player.tints(i, "fill"));
      rows.forEach((row, k) => ctx.fillText(row, 0, down + first + k * LINE));
      ctx.restore();
      return;
    }
    trace(ctx, outline(doc, player, i));
    if (part.fill) {
      ctx.save();
      // The path is already placed. This transform only carries the gradient along with the part.
      ctx.transform(world[o], world[o + 1], world[o + 2], world[o + 3], world[o + 4], world[o + 5]);
      ctx.fillStyle = style(ctx, part.fill, player.tints(i, "fill"));
      ctx.fill(part.evenOdd ? "evenodd" : "nonzero");
      ctx.restore();
    }
    // A canvas takes no width of 0, and would draw with the one before.
    if (part.stroke && player.strokeWidth(i) > 0) {
      ctx.strokeStyle = mix(part.stroke.color, player.tints(i, "stroke"));
      ctx.lineWidth = player.strokeWidth(i);
      ctx.lineCap = part.stroke.cap;
      ctx.lineJoin = part.stroke.join;
      const [dash, cut] = [player.dash(i), player.trimmed(i)];
      ctx.setLineDash(dash);
      if (!cut) ctx.stroke();
      else if (!dash.length) stroke(ctx, cut);
      // Dashes stay where they are on the whole line, however much of its start is missing.
      else for (const piece of cut) stroke(ctx, [piece], piece.before);
    }
    ctx.restore();
  });
}

/** The box around a text part, in the form of an outline. */
export function textBox(ctx: Context, player: Player, i: number): number[][] {
  const text = player.doc.parts[i].text!;
  const words = player.words(i);
  ctx.save();
  const { rows, scale, down, first } = set(ctx, text, words);
  const width = Math.max(...rows.map((row) => ctx.measureText(row).width));
  ctx.restore();
  if (!width) return [];
  const [a, b, c, d, tx, ty] = player.world.subarray(i * 6, i * 6 + 6);
  const left = text.at[0] - width * scale * { left: 0, center: 0.5, right: 1 }[text.align];
  const right = left + width * scale;
  const [top, bottom] = [(first - down) * scale, (first + (rows.length - 1) * LINE + down) * scale];
  const corners = [[left, top], [right, top], [right, bottom], [left, bottom], [left, top]].map(([x, y]) => [a * x + c * (y + text.at[1]) + tx, b * x + d * (y + text.at[1]) + ty]);
  return [corners.flatMap((p, k) => (k ? [...corners[k - 1], ...p, ...p] : p))];
}

/** Gets the font ready. `scale` brings it to its size, `down` is from the middle of the capitals to the line they stand on, and `first` is where the first row is. */
function set(ctx: Context, { size, weight, font, align, width, lines = 1, valign }: Text, words: string): { rows: string[]; scale: number; down: number; first: number } {
  ctx.font = `${weight} ${SET}px ${font ? `"${font}", ` : ""}-apple-system, BlinkMacSystemFont, "Helvetica Neue", system-ui, sans-serif`;
  ctx.textAlign = align;
  const measure = (text: string) => ctx.measureText(text).width;
  const down = ctx.measureText("H").actualBoundingBoxAscent / 2;
  const room = width ? (width * SET) / size : Infinity;
  const full = measure(words);
  if (full <= room) return { rows: [words], scale: size / SET, down, first: 0 };
  const { rows, widest } = lines > 1 ? wrap(words, room, lines, measure) : { rows: [words], widest: full };
  return { rows, scale: (size / SET) * Math.min(1, room / widest), down, first: -(rows.length - 1) * LINE * (valign === "top" ? 0 : valign === "bottom" ? 1 : 0.5) };
}

const outline = (doc: Doc, player: Player, i: number): Contour[] =>
  player.outline(i).map((pts, c) => ({ closed: doc.parts[i].paths![c].closed, pts }));

function stroke(ctx: Context, contours: Contour[], before = 0) {
  trace(ctx, contours);
  ctx.lineDashOffset = before;
  ctx.stroke();
}

function trace(ctx: Context, contours: Contour[]) {
  ctx.beginPath();
  for (const { closed, pts: p } of contours) {
    ctx.moveTo(p[0], p[1]);
    for (let k = 2; k < p.length; k += 6) ctx.bezierCurveTo(p[k], p[k + 1], p[k + 2], p[k + 3], p[k + 4], p[k + 5]);
    if (closed) ctx.closePath();
  }
}

type Tints = { color: string; weight: number }[];

function style(ctx: Context, paint: Paint, tints: Tints): string | CanvasGradient {
  if (paint.color) return mix(paint.color, tints);
  const gradient = paint.linear
    ? ctx.createLinearGradient(...paint.linear.from, ...paint.linear.to)
    : ctx.createRadialGradient(...paint.radial!.center, 0, ...paint.radial!.center, paint.radial!.radius);
  for (const { at, color } of paint.stops!) gradient.addColorStop(at, mix(color, tints));
  return gradient;
}

/** Moves a color part of the way to others, channel by channel. */
function mix(color: string, tints: Tints): string {
  if (!tints.length) return color;
  const read = (hex: string) => [1, 3, 5, 7].map((k) => (k < hex.length ? parseInt(hex.slice(k, k + 2), 16) : 255));
  const base = read(color);
  const out = base.slice();
  for (const tint of tints) read(tint.color).forEach((v, k) => (out[k] += (v - base[k]) * tint.weight));
  const [r, g, b, a] = out.map((v) => Math.min(255, Math.max(0, v)));
  return `rgba(${r.toFixed(2)}, ${g.toFixed(2)}, ${b.toFixed(2)}, ${(a / 255).toFixed(4)})`;
}
