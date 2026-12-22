import type { Doc, Paint } from "./doc.ts";
import type { Player } from "./player.ts";

type Context = CanvasRenderingContext2D;

/** Draws the current frame in canvas units. Set the context's transform first to place and scale it. */
export function draw(ctx: Context, player: Player) {
  const { doc, world, alpha } = player;
  doc.parts.forEach((part, i) => {
    if (!part.paths || alpha[i] <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha[i];
    if (part.clip !== undefined) {
      trace(ctx, doc, player, part.clip);
      ctx.clip(doc.parts[part.clip].evenOdd ? "evenodd" : "nonzero");
    }
    trace(ctx, doc, player, i);
    const o = i * 6;
    if (part.fill) {
      ctx.save();
      // The path is already placed. This transform only carries the gradient along with the part.
      ctx.transform(world[o], world[o + 1], world[o + 2], world[o + 3], world[o + 4], world[o + 5]);
      ctx.fillStyle = style(ctx, part.fill);
      ctx.fill(part.evenOdd ? "evenodd" : "nonzero");
      ctx.restore();
    }
    if (part.stroke) {
      ctx.strokeStyle = part.stroke.color;
      ctx.lineWidth = part.stroke.width * Math.sqrt(Math.abs(world[o] * world[o + 3] - world[o + 1] * world[o + 2]));
      ctx.lineCap = part.stroke.cap;
      ctx.lineJoin = part.stroke.join;
      ctx.stroke();
    }
    ctx.restore();
  });
}

function trace(ctx: Context, doc: Doc, player: Player, i: number) {
  ctx.beginPath();
  player.outline(i).forEach((p, c) => {
    ctx.moveTo(p[0], p[1]);
    for (let k = 2; k < p.length; k += 6) ctx.bezierCurveTo(p[k], p[k + 1], p[k + 2], p[k + 3], p[k + 4], p[k + 5]);
    if (doc.parts[i].paths![c].closed) ctx.closePath();
  });
}

function style(ctx: Context, paint: Paint): string | CanvasGradient {
  if (paint.color) return paint.color;
  const gradient = paint.linear
    ? ctx.createLinearGradient(...paint.linear.from, ...paint.linear.to)
    : ctx.createRadialGradient(...paint.radial!.center, 0, ...paint.radial!.center, paint.radial!.radius);
  for (const { at, color } of paint.stops!) gradient.addColorStop(at, color);
  return gradient;
}
