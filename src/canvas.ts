import type { Doc, Paint } from "./doc.ts";
import type { Contour } from "./path.ts";
import type { Player } from "./player.ts";

type Context = CanvasRenderingContext2D;

/** Draws the current frame in canvas units. Set the context's transform first to place and scale it. */
export function draw(ctx: Context, player: Player) {
  const { doc, world, alpha } = player;
  doc.parts.forEach((part, i) => {
    if (!part.paths || alpha[i] <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha[i];
    for (const clip of part.clip ?? []) {
      trace(ctx, outline(doc, player, clip));
      ctx.clip(doc.parts[clip].evenOdd ? "evenodd" : "nonzero");
    }
    trace(ctx, outline(doc, player, i));
    const o = i * 6;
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
