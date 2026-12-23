import { draw } from "./canvas.ts";
import type { Doc } from "./doc.ts";
import { Player } from "./player.ts";

export { draw, Player };
export type { Doc };

export interface Mounted {
  player: Player;
  fire(trigger: string): void;
  set(input: string, value: number | boolean | string): void;
  unmount(): void;
}

export interface MountOptions {
  /** Hears the names that motions send as they play. */
  onEvent?: (name: string) => void;
  /** Values that hold from the start, such as the tab that is open. Everything is where they lead to, with nothing left to play. */
  inputs?: Record<string, number | boolean | string>;
  /** Hears what every tap sets an input to, even if it was that already. A switch is 1 or 0. */
  onChange?: (input: string, value: number) => void;
}

/**
 * Plays a compiled document in a canvas, centred and scaled to fit, and lets
 * taps on its parts do what the file says.
 */
export function mount(canvas: HTMLCanvasElement, doc: Doc, options: MountOptions = {}): Mounted {
  const ctx = canvas.getContext("2d")!;
  const player = new Player(doc, options.inputs);
  player.onEvent = options.onEvent;
  player.onChange = options.onChange;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let last = performance.now();
  let frame = 0;

  const fit = () => {
    const { width, height } = canvas.getBoundingClientRect();
    const scale = Math.min(width / doc.size[0], height / doc.size[1]);
    return { width, height, scale, x: (width - doc.size[0] * scale) / 2, y: (height - doc.size[1] * scale) / 2 };
  };
  const render = (now: number) => {
    player.reduced = calm.matches;
    player.advance((now - last) / 1000);
    last = now;
    const { width, height, scale, x, y } = fit();
    const ratio = devicePixelRatio;
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(scale * ratio, 0, 0, scale * ratio, x * ratio, y * ratio);
    draw(ctx, player);
    frame = requestAnimationFrame(render);
  };
  const press = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    const { scale, x, y } = fit();
    player.tap((event.clientX - box.left - x) / scale, (event.clientY - box.top - y) / scale);
  };
  canvas.addEventListener("pointerdown", press);
  frame = requestAnimationFrame(render);
  return {
    player,
    fire: (trigger) => player.fire(trigger),
    set: (input, value) => player.set(input, value),
    unmount() {
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointerdown", press);
    },
  };
}
