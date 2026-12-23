import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const missing = spawnSync("ffprobe", ["-version"]).error && "ffmpeg isn't installed";
const film = (...args: string[]) => spawnSync(process.execPath, ["src/cli.ts", "film", "examples/gami/gami.motion.json", ...args], { encoding: "utf8" });

test("a motion plays into a video of its own length, and a .mov is see-through", { skip: missing }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zani-video-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, format] of [["a.mp4", "yuv420p"], ["a.mov", "yuva444p"]]) {
    const out = join(dir, name);
    const made = film("--motion", "hop", "--to", "0.5", "--fps", "20", "--width", "101", "-o", out);
    assert.equal(made.status, 0, made.stderr);
    const { streams: [stream] } = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-count_frames", "-show_streams", "-of", "json", out], { encoding: "utf8" }).stdout);
    assert.deepEqual([stream.nb_read_frames, stream.width % 2, stream.height % 2], ["10", 0, 0]);
    assert.ok(stream.pix_fmt.startsWith(format), stream.pix_fmt);
  }
  const corner = spawnSync("ffmpeg", ["-v", "error", "-i", join(dir, "a.mov"), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"]).stdout;
  assert.equal(corner[3], 0);
});

test("a video says which options don't fit it", () => {
  assert.match(film("--motion", "hop", "--fps", "0", "-o", "x.mp4").stderr, /--fps must be/);
  assert.match(film("--motion", "hop", "--frames", "4", "-o", "x.mp4").stderr, /for pictures/);
});
