import type { Part } from "./doc.ts";

/** One contour as cubic Béziers: x0,y0, then (c1x,c1y,c2x,c2y,x,y) per segment. */
export interface Contour {
  closed: boolean;
  pts: number[];
}

const KAPPA = 0.5522847498;

export function ellipse(cx: number, cy: number, rx: number, ry: number): Contour[] {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    {
      closed: true,
      pts: [
        cx, cy - ry,
        cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy,
        cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry,
        cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy,
        cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry,
      ],
    },
  ];
}

export function rect(x: number, y: number, w: number, h: number, radius = 0): Contour[] {
  const r = Math.min(radius, w / 2, h / 2);
  if (r <= 0) return parsePath(`M${x} ${y}h${w}v${h}h${-w}Z`);
  const k = r * (1 - KAPPA);
  return parsePath(
    `M${x + r} ${y}H${x + w - r}C${x + w - k} ${y} ${x + w} ${y + k} ${x + w} ${y + r}` +
      `V${y + h - r}C${x + w} ${y + h - k} ${x + w - k} ${y + h} ${x + w - r} ${y + h}` +
      `H${x + r}C${x + k} ${y + h} ${x} ${y + h - k} ${x} ${y + h - r}` +
      `V${y + r}C${x} ${y + k} ${x + k} ${y} ${x + r} ${y}Z`,
  );
}

const ARG_COUNT: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Parses SVG path data. Lines, quadratics and arcs all become cubics. Throws on malformed input. */
export function parsePath(d: string): Contour[] {
  const contours: Contour[] = [];
  let current: Contour | null = null;
  let [x, y, startX, startY, ctrlX, ctrlY] = [0, 0, 0, 0, 0, 0];
  let previous = "";
  let at = 0;

  const skip = () => {
    while (at < d.length && /[\s,]/.test(d[at])) at++;
  };
  const number = (): number => {
    skip();
    const match = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(d.slice(at));
    if (!match) throw new Error(`expected a number at character ${at} of the path, near "${d.slice(at, at + 12)}"`);
    at += match[0].length;
    return Number(match[0]);
  };
  const flag = (): number => {
    skip();
    const c = d[at++];
    if (c !== "0" && c !== "1") throw new Error(`expected an arc flag (0 or 1) at character ${at - 1} of the path`);
    return Number(c);
  };
  const cubic = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) => {
    if (!current) {
      current = { closed: false, pts: [x, y] };
      contours.push(current);
    }
    current.pts.push(x1, y1, x2, y2, ex, ey);
    [x, y] = [ex, ey];
  };
  const line = (ex: number, ey: number) =>
    cubic(x + (ex - x) / 3, y + (ey - y) / 3, x + ((ex - x) * 2) / 3, y + ((ey - y) * 2) / 3, ex, ey);
  const quadratic = (qx: number, qy: number, ex: number, ey: number) =>
    cubic(x + ((qx - x) * 2) / 3, y + ((qy - y) * 2) / 3, ex + ((qx - ex) * 2) / 3, ey + ((qy - ey) * 2) / 3, ex, ey);

  skip();
  if (!/[Mm]/.test(d[at] ?? "")) throw new Error("path data must start with M");
  let command = "";
  while (skip(), at < d.length) {
    if (/[a-zA-Z]/.test(d[at])) {
      command = d[at++];
      if (!(command.toUpperCase() in ARG_COUNT)) throw new Error(`unknown path command "${command}"`);
    } else if (command.toUpperCase() === "Z") {
      throw new Error(`unexpected "${d.slice(at, at + 12)}" after Z`);
    } else if (command === "M" || command === "m") {
      command = command === "M" ? "L" : "l";
    }
    const type = command.toUpperCase();
    const relative = command !== type;
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    switch (type) {
      case "M":
        [x, y] = [ox + number(), oy + number()];
        [startX, startY] = [x, y];
        current = null;
        break;
      case "L":
        line(ox + number(), oy + number());
        break;
      case "H":
        line(ox + number(), y);
        break;
      case "V":
        line(x, oy + number());
        break;
      case "C":
      case "S": {
        const smooth = type === "S";
        const reflect = smooth && /[CS]/.test(previous);
        const x1 = smooth ? (reflect ? 2 * x - ctrlX : x) : ox + number();
        const y1 = smooth ? (reflect ? 2 * y - ctrlY : y) : oy + number();
        [ctrlX, ctrlY] = [ox + number(), oy + number()];
        cubic(x1, y1, ctrlX, ctrlY, ox + number(), oy + number());
        break;
      }
      case "Q":
      case "T": {
        if (type === "Q") [ctrlX, ctrlY] = [ox + number(), oy + number()];
        else [ctrlX, ctrlY] = /[QT]/.test(previous) ? [2 * x - ctrlX, 2 * y - ctrlY] : [x, y];
        quadratic(ctrlX, ctrlY, ox + number(), oy + number());
        break;
      }
      case "A": {
        const [rx, ry, turn, large, sweep] = [number(), number(), number(), flag(), flag()];
        for (const c of arc(x, y, rx, ry, turn, large, sweep, ox + number(), oy + number()))
          cubic(c[0], c[1], c[2], c[3], c[4], c[5]);
        break;
      }
      case "Z":
        if (current) (current as Contour).closed = true;
        current = null;
        [x, y] = [startX, startY];
        break;
    }
    previous = type;
  }
  return contours;
}

/** SVG endpoint arc to cubics (SVG 1.1 appendix F.6). */
function arc(
  x1: number, y1: number, rx: number, ry: number, turn: number, large: number, sweep: number, x2: number, y2: number,
): number[][] {
  if (x1 === x2 && y1 === y2) return [];
  [rx, ry] = [Math.abs(rx), Math.abs(ry)];
  if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  const phi = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  const grow = Math.sqrt((px * px) / (rx * rx) + (py * py) / (ry * ry));
  if (grow > 1) [rx, ry] = [rx * grow, ry * grow];
  const denominator = rx * rx * py * py + ry * ry * px * px;
  const root = Math.sqrt(Math.max(0, (rx * rx * ry * ry - denominator) / denominator)) * (large === sweep ? -1 : 1);
  const [cxp, cyp] = [(root * rx * py) / ry, (-root * ry * px) / rx];
  const [cx, cy] = [cos * cxp - sin * cyp + (x1 + x2) / 2, sin * cxp + cos * cyp + (y1 + y2) / 2];
  const from = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let span = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - from;
  if (sweep && span < 0) span += 2 * Math.PI;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  const count = Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9);
  const step = span / count;
  const k = (4 / 3) * Math.tan(step / 4);
  const point = (u: number, v: number) => [cos * rx * u - sin * ry * v + cx, sin * rx * u + cos * ry * v + cy];
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [from + i * step, from + (i + 1) * step];
    return [
      ...point(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
      ...point(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
      ...(i === count - 1 ? [x2, y2] : point(Math.cos(b), Math.sin(b))),
    ];
  });
}

/** Splits every segment into `n` so that skinned paths have enough points to bend smoothly, except those that are to stay `whole`. */
export function subdivide(contour: Contour, n: number, whole = (_segment: number) => false): Contour {
  const out = contour.pts.slice(0, 2);
  for (let i = 0; i + 7 < contour.pts.length; i += 6) {
    let rest = contour.pts.slice(i, i + 8);
    for (let k = whole(i / 6) ? 1 : n; k > 1; k--) {
      const [head, tail] = split(rest, 1 / k);
      out.push(...head.slice(2));
      rest = tail;
    }
    out.push(...rest.slice(2));
  }
  return { closed: contour.closed, pts: out };
}

function split(p: number[], t: number): [number[], number[]] {
  const mix = (a: number[], b: number[]) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const [a, b, c, d] = [p.slice(0, 2), p.slice(2, 4), p.slice(4, 6), p.slice(6, 8)];
  const [ab, bc, cd] = [mix(a, b), mix(b, c), mix(c, d)];
  const [abc, bcd] = [mix(ab, bc), mix(bc, cd)];
  const mid = mix(abc, bcd);
  return [[...a, ...ab, ...abc, ...mid], [...mid, ...bcd, ...cd, ...d]];
}

/** Adds the last side of a closed contour, which is otherwise only implied. */
export function shut({ closed, pts }: Contour): Contour {
  const [x, y, ex, ey] = [pts[0], pts[1], pts[pts.length - 2], pts[pts.length - 1]];
  if (!closed || Math.hypot(ex - x, ey - y) < 0.01) return { closed, pts };
  return { closed, pts: [...pts, ex + (x - ex) / 3, ey + (y - ey) / 3, ex + ((x - ex) * 2) / 3, ey + ((y - ey) * 2) / 3, x, y] };
}

/** Shapes made smaller by the same width all round. */
export function inset(contours: Contour[], by: number): Contour[] {
  const closed = contours.map((c) => shut({ ...c, closed: true }));
  const area = ({ pts }: Contour) => {
    const p = flatten(pts);
    return p.reduce((sum, v, k) => sum + (k % 2 ? 0 : v * p[(k + 3) % p.length] - p[(k + 2) % p.length] * p[k + 1]), 0);
  };
  // Holes go round the other way, so what is inside is on the same side of them.
  const side = Math.sign(closed.map(area).reduce((most, a) => (Math.abs(a) > Math.abs(most) ? a : most), 0));
  return closed.map((c) => {
    const { pts } = c;
    const count = (pts.length - 2) / 6;
    const at = (k: number) => [pts[k * 2], pts[k * 2 + 1]];
    /** Which way is in, at the start of a segment or at its end. */
    const inward = (from: number, ...to: number[]) => {
      const [x, y] = at(from);
      const other = to.map(at).find(([ox, oy]) => Math.hypot(ox - x, oy - y) > 1e-6) ?? [x + 1, y];
      const [dx, dy] = [(other[0] - x) * Math.sign(to[0] - from), (other[1] - y) * Math.sign(to[0] - from)];
      return [(-dy * side) / Math.hypot(dx, dy), (dx * side) / Math.hypot(dx, dy)];
    };
    const moved = Array.from({ length: count + 1 }, (_, i) => {
      const [into, out] = [(i || count) * 3, (i % count) * 3];
      const [a, b] = [inward(into, into - 1, into - 2, into - 3), inward(out, out + 1, out + 2, out + 3)];
      const [x, y] = at(i * 3);
      // The sharper a corner, the further in it goes, but not past its neighbors.
      const near = Math.min(...[into - 3, out + 3].map(at).map(([ox, oy]) => Math.hypot(ox - x, oy - y)));
      const far = Math.min(Math.SQRT2 / Math.sqrt(Math.max(1e-6, 1 + a[0] * b[0] + a[1] * b[1])), Math.max(1, near / by));
      const size = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      return [x + ((a[0] + b[0]) / size) * by * far, y + ((a[1] + b[1]) / size) * by * far];
    });
    const result = [...moved[0]];
    for (let i = 0; i < count; i++) {
      const [[ax, ay], [px, py], [qx, qy], [bx, by]] = [0, 1, 2, 3].map((k) => at(i * 3 + k));
      const [[sx, sy], [ex, ey]] = [moved[i], moved[i + 1]];
      const scale = Math.hypot(ex - sx, ey - sy) / (Math.hypot(bx - ax, by - ay) || 1);
      result.push(sx + (px - ax) * scale, sy + (py - ay) * scale, ex + (qx - bx) * scale, ey + (qy - by) * scale, ex, ey);
    }
    return { closed: true, pts: result };
  });
}

/** What is left of a contour, and how much of it was cut off before that. */
export interface Cut extends Contour {
  before: number;
}

/** The stretch of some contours between two fractions of their whole length. */
export function trim(contours: Contour[], start: number, end: number): Cut[] {
  const CHORDS = 16;
  const pieces = contours.map(({ pts }) =>
    Array.from({ length: (pts.length - 2) / 6 }, (_, i) => {
      const segment = pts.slice(i * 6, i * 6 + 8);
      const line = flatten(segment, CHORDS);
      const marks = [0];
      for (let k = 2; k < line.length; k += 2) marks.push(marks[marks.length - 1] + Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]));
      return { segment, marks };
    }),
  );
  const total = pieces.flat().reduce((sum, { marks }) => sum + marks[CHORDS], 0);
  const [from, to] = [start * total, end * total];
  const out: Cut[] = [];
  let walked = 0;
  for (const contour of pieces) {
    const first = walked;
    let open: Cut | null = null;
    for (const { segment, marks } of contour) {
      const place = (length: number) => {
        const k = marks.findIndex((m, i) => i > 0 && m >= length);
        return k < 0 ? 1 : (k - 1 + (length - marks[k - 1]) / (marks[k] - marks[k - 1] || 1)) / CHORDS;
      };
      const [a, b] = [Math.max(0, from - walked), Math.min(marks[CHORDS], to - walked)];
      const before = walked - first + a;
      walked += marks[CHORDS];
      if (b - a < 1e-6) continue;
      const [t0, t1] = [place(a), place(b)];
      const cut = split(split(segment, t1)[0], t0 / t1)[1];
      if (open) open.pts.push(...cut.slice(2));
      else out.push((open = { closed: false, pts: cut, before }));
    }
  }
  return out;
}

/** Two straight bones with the joint between them rounded off. */
export function limbCurve(from: [number, number], joint: [number, number], to: [number, number]): number[] {
  const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const [a, b] = [mix(from, joint, 0.4), mix(joint, to, 0.6)];
  return [
    ...from, ...mix(from, a, 1 / 3), ...mix(from, a, 2 / 3), ...a,
    ...mix(a, joint, 2 / 3), ...mix(b, joint, 2 / 3), ...b,
    ...mix(b, to, 1 / 3), ...mix(b, to, 2 / 3), ...to,
  ];
}

/** Finds points along a line by how much of its length lies before them. */
export function measure(contour: Contour): (t: number) => [number, number] {
  const p = flatten(contour.pts, 48);
  const marks = [0];
  for (let k = 2; k < p.length; k += 2) marks.push(marks[marks.length - 1] + Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]));
  return (t) => {
    const length = t * marks[marks.length - 1];
    const found = marks.findIndex((m) => m >= length);
    // Beyond either end the line goes on straight.
    const i = found < 0 ? marks.length - 1 : Math.max(1, found);
    const u = (length - marks[i - 1]) / (marks[i] - marks[i - 1] || 1);
    return [p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * u, p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * u];
  };
}

/** Where a route has led to after a share `t` of the way: how far across, down, and round in degrees. Past an open end it goes straight on. */
export function follow({ closed, points, turns }: NonNullable<Part["route"]>, t: number): [number, number, number] {
  const last = points.length / 2 - 2;
  const steps = (closed ? t - Math.floor(t) : t) * (last + 1);
  const i = Math.min(last, Math.max(0, Math.floor(steps)));
  const u = steps - i;
  const [x, y, nx, ny] = [points[i * 2], points[i * 2 + 1], points[i * 2 + 2], points[i * 2 + 3]];
  return [x + (nx - x) * u, y + (ny - y) * u, turns ? turns[i] + (turns[i + 1] - turns[i]) * Math.min(1, Math.max(0, u)) : 0];
}

/** Draws along a line from `t0` to `t1`: the line itself, or a tube around it when there are widths. */
export function along(line: (t: number) => [number, number], [t0, t1]: number[], widths?: number[], ends = [1, 1], open = false): Contour {
  const STEPS = 6;
  const point = (t: number, side: number): [number, number] => {
    const at = t0 + (t1 - t0) * t;
    const [a, b, [x, y]] = [line(at - 0.004), line(at + 0.004), line(at)];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const half = widths ? (side * (widths[0] + (widths[1] - widths[0]) * t)) / 2 : 0;
    return [x - ((b[1] - a[1]) / long) * half, y + ((b[0] - a[0]) / long) * half];
  };
  /** One side as smooth curves through points on it. */
  const edge = (from: number, to: number, side: number) => {
    const pts: number[] = [];
    for (let i = 0; i < STEPS; i++) {
      const [s, e] = [from + ((to - from) * i) / STEPS, from + ((to - from) * (i + 1)) / STEPS];
      const [a, b] = [point(s, side), point(e, side)];
      const reach = Math.hypot(b[0] - a[0], b[1] - a[1]) / 3;
      const handle = (t: number, [x, y]: number[], sign: number) => {
        const [c, d] = [point(t - (e - s) * 0.05, side), point(t + (e - s) * 0.05, side)];
        const long = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
        return [x + ((d[0] - c[0]) / long) * reach * sign, y + ((d[1] - c[1]) / long) * reach * sign];
      };
      pts.push(...handle(s, a, 1), ...handle(e, b, -1), ...b);
    }
    return pts;
  };
  if (!widths) return { closed: false, pts: [...point(0, 1), ...edge(0, 1, 1)] };
  const cap = (t: number, side: number, out: number) => {
    const [a, b] = [point(t, 1), point(t, -1)];
    // The cap leans straight out, at a right angle to the line between the two sides.
    const lean = (out * 2) / 3;
    const [nx, ny] = [-(b[1] - a[1]) * lean, (b[0] - a[0]) * lean];
    const [from, to] = side > 0 ? [a, b] : [b, a];
    return [from[0] - nx, from[1] - ny, to[0] - nx, to[1] - ny, ...to];
  };
  const pts = [...point(0, 1), ...edge(0, 1, 1), ...cap(1, 1, -ends[1]), ...edge(1, 0, -1)];
  if (!open) pts.push(...cap(0, -1, ends[0]));
  return { closed: !open, pts };
}

/** The mirror image of some contours around a vertical line. */
export function reflect(contours: Contour[], axis: number): Contour[] {
  return contours.map(({ closed, pts }) => ({ closed, pts: pts.map((v, k) => (k % 2 ? v : 2 * axis - v)) }));
}

/** Both halves of a shape. Closed halves turn the same way, so that they never cut holes in each other. */
export function join(contours: Contour[], axis: number): Contour[] {
  const back = (pts: number[]) => pts.flatMap((_, k) => (k % 2 ? [] : [pts[pts.length - 2 - k], pts[pts.length - 1 - k]]));
  return [...contours, ...reflect(contours, axis).map((c) => (c.closed ? { closed: true, pts: back(c.pts) } : c))];
}

/** Straight-line approximation, for hit tests and bounds. */
export function flatten(pts: ArrayLike<number>, steps = 8): number[] {
  const out = [pts[0], pts[1]];
  for (let i = 0; i + 7 < pts.length; i += 6) {
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const s = 1 - t;
      const [a, b, c, d] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
      out.push(
        a * pts[i] + b * pts[i + 2] + c * pts[i + 4] + d * pts[i + 6],
        a * pts[i + 1] + b * pts[i + 3] + c * pts[i + 5] + d * pts[i + 7],
      );
    }
  }
  return out;
}

export function contains(contours: ArrayLike<number>[], x: number, y: number): boolean {
  let winding = 0;
  for (const contour of contours) {
    const p = flatten(contour);
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const [ax, ay, bx, by] = [p[j], p[j + 1], p[i], p[i + 1]];
      const side = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
      if (ay <= y && by > y && side > 0) winding++;
      else if (ay > y && by <= y && side < 0) winding--;
    }
  }
  return winding !== 0;
}

/** Whether a point is within `reach` of any of the lines. */
export function near(contours: ArrayLike<number>[], x: number, y: number, reach: number): boolean {
  return contours.some((contour) => {
    const p = flatten(contour);
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, ay, dx, dy] = [p[i], p[i + 1], p[i + 2] - p[i], p[i + 3] - p[i + 1]];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= reach) return true;
    }
    return false;
  });
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bounds(contours: ArrayLike<number>[]): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const contour of contours) {
    const p = flatten(contour);
    for (let i = 0; i < p.length; i += 2) {
      box.minX = Math.min(box.minX, p[i]);
      box.maxX = Math.max(box.maxX, p[i]);
      box.minY = Math.min(box.minY, p[i + 1]);
      box.maxY = Math.max(box.maxY, p[i + 1]);
    }
  }
  return box;
}
