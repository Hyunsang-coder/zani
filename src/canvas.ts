import type { Doc, Paint, Text } from "./doc.ts";
import type { Contour } from "./path.ts";
import type { Player } from "./player.ts";

type Context = CanvasRenderingContext2D;

/** Text is set at one size and scaled from there, so that it comes out the same whatever the units of the canvas are. */
const SET = 100;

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
      const { scale, down } = set(ctx, part.text, words);
      ctx.transform(world[o], world[o + 1], world[o + 2], world[o + 3], world[o + 4], world[o + 5]);
      ctx.translate(...part.text.at);
      ctx.scale(scale, scale);
      ctx.fillStyle = mix(part.fill!.color!, player.tints(i, "fill"));
      ctx.fillText(words, 0, down);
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
    if (part.stroke) {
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
  const { scale, down } = set(ctx, text, words);
  const { width } = ctx.measureText(words);
  ctx.restore();
  if (!width) return [];
  const [a, b, c, d, tx, ty] = player.world.subarray(i * 6, i * 6 + 6);
  const left = text.at[0] - width * scale * { left: 0, center: 0.5, right: 1 }[text.align];
  const [right, half] = [left + width * scale, down * scale];
  const corners = [[left, -half], [right, -half], [right, half], [left, half], [left, -half]].map(([x, y]) => [a * x + c * (y + text.at[1]) + tx, b * x + d * (y + text.at[1]) + ty]);
  return [corners.flatMap((p, k) => (k ? [...corners[k - 1], ...p, ...p] : p))];
}

/** Gets the font ready. `scale` brings it to its size, and `down` is from the middle of the capitals to the line they stand on. */
function set(ctx: Context, { size, weight, font, align, width }: Text, words: string): { scale: number; down: number } {
  ctx.font = `${weight} ${SET}px ${font ? `"${font}", ` : ""}-apple-system, BlinkMacSystemFont, "Helvetica Neue", system-ui, sans-serif`;
  ctx.textAlign = align;
  const full = (ctx.measureText(words).width * size) / SET;
  return { scale: (size / SET) * (width && full > width ? width / full : 1), down: ctx.measureText("H").actualBoundingBoxAscent / 2 };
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
