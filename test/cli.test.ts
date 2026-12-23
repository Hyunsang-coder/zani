import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";

function film(play: string) {
  const dir = mkdtempSync(join(tmpdir(), "zani-film-"));
  try {
    const out = join(dir, "film.png");
    const args = ["src/cli.ts", "film", "examples/gami/gami.motion.json", "--play", play, "--width", "64", "-o", out];
    const { status, stderr } = spawnSync(process.execPath, args, { encoding: "utf8" });
    return { status, stderr, wrote: existsSync(out) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const play of ["0.1.2:poke,0.3:poke", ".:lookX=1", "0:poke,1..2:@60/40", "0:@1.2.3/40", "0:@60/.", "9".repeat(310) + ":poke"]) {
  test(`film rejects invalid --play numbers in ${play.slice(0, 32)}`, () => {
    const result = film(play);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--play/);
    assert.equal(result.wrote, false);
  });
}

test("film accepts decimal times and tap coordinates in --play", () => {
  const result = film(".1:poke,0.2:lookX=0.5,1.:@60.5/40");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.wrote, true);
});

test("film measures a picture, and puts a drawing beside it at the same height", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zani-film-"));
  const run = (...args: string[]) => spawnSync(process.execPath, ["src/cli.ts", "film", ...args], { encoding: "utf8" });
  try {
    const [picture, svg, out] = ["picture.png", "art.svg", "out.png"].map((name) => join(dir, name));
    const canvas = createCanvas(200, 400);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 200, 400);
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(50, 100, 100, 200);
    writeFileSync(picture, canvas.toBuffer("image/png"));
    writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 900"><rect id="box" x="300" y="100" width="300" height="600" fill="#0000ff"/></svg>`);

    assert.equal(run(picture, "--crop", "50,100,100,50", "--width", "600", "-o", out).status, 0);
    const grid = await loadImage(readFileSync(out));
    assert.deepEqual([grid.width, grid.height], [600, 300]);

    assert.equal(run(svg, "--beside", picture, "--width", "300", "-o", out).status, 0);
    const both = await loadImage(readFileSync(out));
    assert.deepEqual([both.width, both.height], [150 * 2 + 24 * 3, 300 + 24 * 2]);

    const over = run(picture, "-o", picture);
    assert.equal(over.status, 1);
    assert.match(over.stderr, /Pick another name/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
