import assert from "node:assert/strict";
import { test } from "node:test";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load } from "../src/file.ts";
import { chrome, preview } from "./browser.ts";

test("a person can put a rig right with the mouse", { skip: !chrome && "there is no Chrome here" }, async () => {
  const file = join(mkdtempSync(join(tmpdir(), "zani-")), "fox.motion.json");
  copyFileSync(new URL("../examples/fox/fox.motion.json", import.meta.url), file);
  const before = readFileSync(file, "utf8");
  const now = () => readFileSync(file, "utf8");
  const part = (id: string) => load(now(), false, file).source!.parts.find((p) => p.id === id)!;
  const page = await preview(file);
  try {
    await page.press("Joints");
    /** Where a joint is on the screen, by the view the page itself works out for the drawing. */
    const at = (id: string, kind: string, last = false) => page.run<number[]>(`(async () => {
      const [{ compile }, { Player }, { bounds }, { joints, still }] = await Promise.all(["/compile.js", "/player.js", "/path.js", "/preview/joints.js"].map((m) => import(m)));
      const { source, libraries } = await (await fetch("/state")).json();
      const rest = new Player(still(compile(source, libraries).doc));
      const box = bounds(rest.doc.parts.flatMap((p, i) => ((p.fill || p.stroke) && p.paths && rest.alpha[i] > 0.01 ? rest.outline(i) : [])));
      const [w, h] = [box.maxX - box.minX, box.maxY - box.minY];
      const edge = Math.max(w, h) * 0.06;
      const screen = document.querySelector("#bench").getBoundingClientRect();
      const room = screen.height - (document.querySelector("#inputs").hidden ? 0 : document.querySelector("#inputs").offsetHeight + 20);
      const scale = Math.min(screen.width / (w + 2 * edge), room / (h + 2 * edge));
      const found = joints(source, rest, ${JSON.stringify(id)}).filter((j) => j.part === ${JSON.stringify(id)} && j.kind === ${JSON.stringify(kind)}).at(${last ? -1 : 0});
      return [screen.left + screen.width / 2 + (found.at[0] - (box.minX + box.maxX) / 2) * scale, screen.top + room / 2 + (found.at[1] - (box.minY + box.maxY) / 2) * scale];
    })()`);
    const saved = (was: string) => page.until("the change to be saved", () => now() !== was);
    const undo = async (to: string) => {
      await page.until("Undo", () => page.run<boolean>('!document.querySelector("#undo").disabled'));
      await page.press("Undo");
      await page.until("the page to show the change undone", async () => now() === to && (await page.run<boolean>('document.querySelector("#saved").textContent === "Undone"')));
    };

    // A click alone changes nothing. It selects the leg.
    const hip = await at("legR", "from");
    await page.drag(hip, hip);
    assert.match(await page.run<string>('document.querySelector("#panel").textContent'), /legR.*Bend the other way/);
    assert.equal(now(), before);

    // Both lines of a leg go along, and one step back undoes both.
    const from = part("legR").limb!.from;
    await page.drag(hip, [hip[0] + 12, hip[1]]);
    await saved(before);
    assert.ok(part("legR").limb!.from[0] > from[0] + 5);
    assert.deepEqual(part("legRLine").limb!.from, part("legR").limb!.from);
    await undo(before);

    // The hand comes along with the end of the arm, unless Alt is held.
    const wrist = await at("armL", "hose", true);
    const hand = part("handL").pivot!;
    await page.drag(wrist, [wrist[0] - 15, wrist[1]]);
    await saved(before);
    assert.ok(part("handL").pivot![0] < hand[0] - 5);
    await undo(before);
    await page.drag(wrist, [wrist[0] - 15, wrist[1]], 1);
    await saved(before);
    assert.deepEqual(part("handL").pivot, hand);
    await undo(before);

    // An elbow slides along the arm, and stays on it.
    const [elbow, root] = [await at("armL", "elbow"), await at("armL", "hose")];
    await page.drag(elbow, root);
    await saved(before);
    assert.equal(part("armL").hose!.bend, 0);
    assert.equal(part("armL").hose!.path, load(before, false, file).source!.parts.find((p) => p.id === "armL")!.hose!.path);
    await undo(before);

    // What can't work is refused with a reason, and the page goes on.
    const foot = await at("footR", "pivot");
    await page.drag(await at("legR", "from"), foot);
    await page.until("the reason", () => page.run<boolean>('/starts and ends at the same point/.test(document.querySelector("#panel .error")?.textContent)'));
    assert.equal(now(), before);

    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});
