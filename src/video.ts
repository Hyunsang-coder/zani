import { spawn } from "node:child_process";
import { once } from "node:events";
import { createCanvas } from "@napi-rs/canvas";
import { draw } from "./canvas.ts";
import type { Doc } from "./doc.ts";
import { runner } from "./film.ts";
import type { FilmOptions } from "./film.ts";
import { Player } from "./player.ts";

/** For each kind of file, what ffmpeg makes it with. Only a .mov is see-through, for laying over something else in a video editor. */
const CODECS: Record<string, string[]> = {
  ".mp4": ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-movflags", "+faststart"],
  ".mov": ["-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le"],
};

export const isVideo = (file: string) => file.slice(-4).toLowerCase() in CODECS;

/** Plays what a film would show, frame by frame, into a video file. Needs ffmpeg. */
export async function video(doc: Doc, options: Omit<FilmOptions, "frames" | "trail" | "opening">, fps: number, file: string): Promise<void> {
  const kind = file.slice(-4).toLowerCase();
  const { from, to } = options;
  const [left, top, wide, high] = options.crop ?? [0, 0, ...doc.size];
  // H.264 takes only even sizes.
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  const [width, height] = [even(options.width), even((options.width * high) / wide)];
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
  const back = options.back ?? (kind === ".mp4" ? "#ffffff" : undefined);
  const player = new Player(doc, options.inputs);
  player.reduced = options.reduced ?? false;
  const run = runner(player, options.events);

  const ffmpeg = spawn("ffmpeg", ["-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-r", String(fps), "-i", "-", ...CODECS[kind], file], { stdio: ["pipe", "ignore", "pipe"] });
  let said = "";
  ffmpeg.stderr.on("data", (data) => { said += data; });
  // It can quit before it has read everything. What it said then is the error to show.
  ffmpeg.stdin.on("error", () => {});
  const done = new Promise<void>((resolve, reject) => {
    ffmpeg.on("error", (error: NodeJS.ErrnoException) => reject(error.code === "ENOENT" ? new Error("A video needs ffmpeg, which isn't installed. On a Mac: brew install ffmpeg") : error));
    ffmpeg.on("close", (code) => (code ? reject(new Error(`ffmpeg: ${said.trim()}`)) : resolve()));
  });
  const write = async () => {
    const count = Math.max(1, Math.round((to - from) * fps));
    for (let n = 0; n < count && ffmpeg.exitCode === null; n++) {
      run(from + n / fps);
      ctx.clearRect(0, 0, width, height);
      if (back) {
        ctx.fillStyle = back;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.save();
      ctx.scale(width / wide, height / high);
      ctx.translate(-left, -top);
      draw(ctx, player);
      ctx.restore();
      if (!ffmpeg.stdin.write(Buffer.from(ctx.getImageData(0, 0, width, height).data))) await once(ffmpeg.stdin, "drain");
    }
    ffmpeg.stdin.end();
  };
  await Promise.race([done, write().catch((error) => { if (error.code !== "EPIPE") throw error; }).then(() => done)]);
}
