import assert from "node:assert/strict";
import { test } from "node:test";
import { bounds, contains, ellipse, flatten, parsePath, subdivide, trim } from "../src/path.ts";
import type { Contour } from "../src/path.ts";

const ends = (d: string) => parsePath(d).map((c) => c.pts.slice(-2).map((v) => Math.round(v * 1000) / 1000));

test("relative, shorthand and packed path data", () => {
  assert.deepEqual(ends("m10-5l5 5h10v-3"), [[25, -3]]);
  assert.deepEqual(ends("M0 0 10 10 20 0z m5 5 l1 1"), [[20, 0], [6, 6]]);
  assert.deepEqual(ends("M.5.5L1.5.5"), [[1.5, 0.5]]);
});

test("S reflects the previous handle, and T the previous control point", () => {
  const s = parsePath("M0 0C0 10 10 10 10 0S20-10 20 0")[0].pts;
  assert.deepEqual(s.slice(8, 10), [10, -10]);
  const t = parsePath("M0 0Q5 10 10 0T20 0")[0].pts;
  assert.ok(Math.abs(t[9] - (-10 * 2) / 3) < 1e-9);
});

test("arcs become cubics that stay on the circle", () => {
  const { pts } = parsePath("M0 10A10 10 0 1 1 10 20")[0];
  const box = bounds([pts]);
  assert.ok(Math.abs(box.maxX - 20) < 0.01 && Math.abs(box.minY) < 0.01);
  // Flags may be written without separators.
  assert.deepEqual(ends("M0 0a5 5 0 0110 0"), [[10, 0]]);
});

test("bad path data says where it went wrong", () => {
  assert.throws(() => parsePath("M0 0L10"), /expected a number at character 7/);
  assert.throws(() => parsePath("L0 0"), /must start with M/);
  assert.throws(() => parsePath("M0 0X1"), /unknown path command "X"/);
});

test("subdividing keeps the outline", () => {
  const [circle] = ellipse(50, 50, 40, 20);
  const fine = subdivide(circle, 4);
  assert.equal((fine.pts.length - 2) / 6, 16);
  assert.ok(Math.abs(bounds([fine.pts]).maxX - 90) < 1e-6);
});

test("a trimmed line keeps the right length, across corners and separate lines", () => {
  const lines = parsePath("M0 0H40V20 M100 0H140");
  const length = (contours: Contour[]) => contours.reduce((sum, c) => {
    const p = flatten(c.pts, 64);
    for (let i = 2; i < p.length; i += 2) sum += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    return sum;
  }, 0);
  const cut = trim(lines, 0.1, 0.8);
  assert.ok(Math.abs(length(cut) - 70) < 1e-6);
  assert.deepEqual(cut.map((c) => [c.pts.slice(0, 2), c.pts.slice(-2)].flat().map((v) => Math.round(v))), [[10, 0, 40, 20], [100, 0, 120, 0]]);
  assert.deepEqual(trim(lines, 0.5, 0.5), []);
});

test("hit testing", () => {
  const circle = ellipse(50, 50, 40, 20).map((c) => c.pts);
  assert.ok(contains(circle, 50, 50) && contains(circle, 85, 50));
  assert.ok(!contains(circle, 85, 65) && !contains(circle, 95, 50));
});
