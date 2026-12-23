import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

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
