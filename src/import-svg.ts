import { DOMParser } from "@xmldom/xmldom";
import type { Element } from "@xmldom/xmldom";
import { inline } from "./file.ts";
import { bounds, parsePath, ellipse, rect } from "./path.ts";
import type { Contour } from "./path.ts";
import type { SourcePaint, SourcePart } from "./source.ts";

type Matrix = [number, number, number, number, number, number];
type Style = Record<string, string>;

const INHERITED = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "fill-rule", "fill-opacity", "stroke-opacity"];
const SKIPPED = new Set(["defs", "title", "desc", "metadata", "style", "clipPath", "mask", "linearGradient", "radialGradient", "filter", "symbol"]);

/**
 * Flattens an SVG into parts. Groups become shapeless parents, transforms are
 * baked into the paths, and pivots start at each part's centre.
 */
export function importSvg(svg: string, name: string): { source: string; parts: SourcePart[]; warnings: string[]; viewBox: number[] } {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (root?.localName !== "svg") throw new Error("not an SVG file");
  const warnings = new Set<string>();
  const parts: SourcePart[] = [];
  const used = new Set<string>();
  const unseen: string[] = [];
  const byId = new Map<string, Element>();
  for (const el of Array.from(root.getElementsByTagName("*"))) if (el.getAttribute("id")) byId.set(el.getAttribute("id")!, el);
  if (root.getElementsByTagName("style").length) warnings.add("CSS in <style> is ignored. Export with presentation attributes instead");

  const box = (root.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const [x0, y0, w, h] = box.length === 4 ? box : [0, 0, parseFloat(root.getAttribute("width") ?? "400"), parseFloat(root.getAttribute("height") ?? "400")];

  const unique = (el: Element, parent?: string) => {
    const base = (el.getAttribute("id") || (parent ? `${parent}-1` : el.localName!)).trim().replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "part";
    let id = base;
    for (let n = 2; used.has(id); n++) id = base.endsWith("-1") ? base.replace(/1$/, String(n)) : `${base}${n}`;
    used.add(id);
    return id;
  };

  const visit = (el: Element, parent: string | undefined, matrix: Matrix, inherited: Style) => {
    if (SKIPPED.has(el.localName!)) return;
    const own = styleOf(el);
    const hidden = own.display === "none" || own.visibility === "hidden";
    const style = { ...inherited };
    for (const key of INHERITED) if (own[key]) style[key] = own[key];
    const m = multiply(matrix, parseTransform(el.getAttribute("transform") ?? ""));
    for (const key of ["filter", "mask", "clip-path"]) if (own[key] && own[key] !== "none") warnings.add(`${key} on <${el.localName}${el.getAttribute("id") ? ` id="${el.getAttribute("id")}"` : ""}> is ignored`);
    const opacity = hidden ? 0 : own.opacity === undefined ? 1 : Number(own.opacity);

    if (el.localName === "g" || el === root) {
      let id = parent;
      if (el !== root) {
        id = unique(el, parent);
        parts.push({ id, parent, ...(opacity < 1 && { opacity }) });
        if (hidden) unseen.push(id);
      }
      const index = parts.length - 1;
      for (const child of Array.from(el.childNodes)) if (child.nodeType === 1) visit(child as Element, id, m, style);
      if (el !== root) {
        const inside = parts.slice(index + 1);
        if (!inside.length) parts.splice(index, 1);
        else {
          const all = bounds(inside.filter((p) => p.shape).flatMap((p) => parsePath(p.shape as string).map((c) => c.pts)));
          parts[index].pivot = [round((all.minX + all.maxX) / 2), round((all.minY + all.maxY) / 2)];
        }
      }
      return;
    }

    const contours = geometry(el);
    if (!contours) {
      warnings.add(`<${el.localName}> is not supported and was left out`);
      return;
    }
    const placed = contours.map((c) => ({ closed: c.closed, pts: apply(m, c.pts) }));
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    const part: SourcePart = { id: unique(el, parent), parent, shape: write(placed) };
    const fill = style.fill ?? "#000000";
    if (fill !== "none") part.fill = paint(fill, Number(style["fill-opacity"] ?? 1), m, placed, byId, warnings);
    if (style.stroke && style.stroke !== "none") {
      const color = paint(style.stroke, Number(style["stroke-opacity"] ?? 1), m, placed, byId, warnings);
      part.stroke = {
        color: typeof color === "string" ? color : color.stops[0][1], width: round(parseFloat(style["stroke-width"] ?? "1") * scale),
        cap: style["stroke-linecap"] === "round" ? "round" : "butt", join: style["stroke-linejoin"] === "round" ? "round" : "miter",
      };
      const dash = (style["stroke-dasharray"]?.match(/[\d.]+/g) ?? []).map((v) => round(Number(v) * scale));
      // An odd list goes round twice, so that every length is a dash once and a gap once.
      if (dash.some((v) => v > 0)) part.stroke.dash = dash.length % 2 ? [...dash, ...dash] : dash;
    }
    if (style["fill-rule"] === "evenodd" && placed.length > 1) part.evenOdd = true;
    if (opacity < 1) part.opacity = opacity;
    if (/^route/i.test(part.id) && part.stroke && !part.fill) {
      part.opacity = 0;
      warnings.add(`"${part.id}" is a way to go and not something to see, so it is kept with opacity 0. Give what travels "route": {"along": "${part.id}"}`);
    }
    if (part.fill || part.stroke) {
      parts.push(part);
      if (hidden) unseen.push(part.id);
    }
  };
  visit(root, undefined, [1, 0, 0, 1, -x0, -y0], {});

  if (unseen.length) warnings.add(`hidden in the SVG, so kept with opacity 0: ${unseen.join(", ")}`);

  const lines = parts.map((p) => `    ${inline(p)}`);
  const source = `{\n  "format": 1,\n  "name": ${JSON.stringify(name)},\n  "size": [${round(w)}, ${round(h)}],\n  "parts": [\n${lines.join(",\n")}\n  ],\n  "motions": {},\n  "layers": {}\n}\n`;
  return { source, parts, warnings: [...warnings], viewBox: [x0, y0, w, h] };
}

function styleOf(el: Element): Style {
  const style: Style = {};
  for (const key of [...INHERITED, "opacity", "display", "visibility", "filter", "mask", "clip-path"]) {
    const value = el.getAttribute(key);
    if (value) style[key] = value.trim();
  }
  for (const rule of (el.getAttribute("style") ?? "").split(";")) {
    const [key, value] = rule.split(":");
    if (value) style[key.trim()] = value.trim();
  }
  return style;
}

function geometry(el: Element): Contour[] | null {
  const n = (key: string, fallback = 0) => parseFloat(el.getAttribute(key) ?? String(fallback));
  switch (el.localName) {
    case "path":
      return parsePath(el.getAttribute("d") ?? "M0 0");
    case "rect":
      return rect(n("x"), n("y"), n("width"), n("height"), n("rx", n("ry")));
    case "circle":
      return ellipse(n("cx"), n("cy"), n("r"), n("r"));
    case "ellipse":
      return ellipse(n("cx"), n("cy"), n("rx"), n("ry"));
    case "line":
      return parsePath(`M${n("x1")} ${n("y1")}L${n("x2")} ${n("y2")}`);
    case "polyline":
    case "polygon":
      return parsePath(`M${el.getAttribute("points")}${el.localName === "polygon" ? "Z" : ""}`);
    default:
      return null;
  }
}

function paint(value: string, opacity: number, m: Matrix, contours: Contour[], byId: Map<string, Element>, warnings: Set<string>): SourcePaint {
  const reference = /^url\(["']?#([^"')]+)["']?\)/.exec(value);
  if (!reference) return color(value, opacity, warnings);
  const gradient = byId.get(reference[1]);
  if (!gradient) return color("#000000", opacity, warnings);
  const link = gradient.getAttribute("href") ?? gradient.getAttribute("xlink:href");
  const holder = gradient.getElementsByTagName("stop").length || !link ? gradient : (byId.get(link.slice(1)) ?? gradient);
  const stops = Array.from(holder.getElementsByTagName("stop")).map((s): [number, string] => {
    const own = s.getAttribute("style") ?? "";
    const read = (key: string) => s.getAttribute(key) ?? new RegExp(`${key}:\\s*([^;]+)`).exec(own)?.[1];
    const offset = s.getAttribute("offset") ?? "0";
    return [parseFloat(offset) / (offset.endsWith("%") ? 100 : 1), color(read("stop-color") ?? "#000000", opacity * Number(read("stop-opacity") ?? 1), warnings)];
  });
  if (stops.length < 2) return stops[0]?.[1] ?? color("#000000", opacity, warnings);
  const userSpace = gradient.getAttribute("gradientUnits") === "userSpaceOnUse";
  const local = parseTransform(gradient.getAttribute("gradientTransform") ?? "");
  const box = bounds(contours.map((c) => c.pts));
  const size = [box.maxX - box.minX, box.maxY - box.minY];
  const place = (x: number, y: number): [number, number] => {
    const [px, py] = apply(local, [x, y]);
    const [ox, oy] = userSpace ? apply(m, [px, py]) : [box.minX + px * size[0], box.minY + py * size[1]];
    return [round(ox), round(oy)];
  };
  const n = (key: string, fallback: string) => {
    const raw = gradient.getAttribute(key) ?? fallback;
    return parseFloat(raw) / (raw.endsWith("%") ? 100 : 1);
  };
  if (gradient.localName === "linearGradient") return { linear: { from: place(n("x1", "0"), n("y1", "0")), to: place(n("x2", "1"), n("y2", "0")) }, stops };
  const center = place(n("cx", "0.5"), n("cy", "0.5"));
  const edge = place(n("cx", "0.5") + n("r", "0.5"), n("cy", "0.5"));
  return { radial: { center, radius: round(Math.hypot(edge[0] - center[0], edge[1] - center[1])) }, stops };
}

const NAMED: Record<string, string> = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", gray: "#808080", grey: "#808080", currentcolor: "#000000" };

function color(value: string, opacity: number, warnings: Set<string>): string {
  const v = value.toLowerCase();
  let hex = NAMED[v];
  if (/^#[0-9a-f]{3}$/.test(v)) hex = `#${[...v.slice(1)].map((c) => c + c).join("")}`;
  else if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(v)) {
    hex = v.slice(0, 7);
    if (v.length > 7) opacity *= parseInt(v.slice(7), 16) / 255;
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(v)?.[1].split(/[\s,/]+/).map(Number);
  if (rgb) {
    hex = `#${rgb.slice(0, 3).map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
    opacity *= rgb[3] ?? 1;
  }
  if (!hex) {
    warnings.add(`color "${value}" was not understood and became black`);
    hex = "#000000";
  }
  return opacity < 1 ? hex + Math.round(opacity * 255).toString(16).padStart(2, "0") : hex;
}

const round = (v: number) => Number(v.toFixed(2)) + 0;

function write(contours: Contour[]): string {
  return contours
    .map(({ closed, pts }) => {
      let d = `M${round(pts[0])} ${round(pts[1])}`;
      for (let k = 2; k < pts.length; k += 6) {
        const [x0, y0, x3, y3] = [pts[k - 2], pts[k - 1], pts[k + 4], pts[k + 5]];
        const straight = [1, 2].every((n) => Math.hypot(pts[k + n * 2 - 2] - (x0 + ((x3 - x0) * n) / 3), pts[k + n * 2 - 1] - (y0 + ((y3 - y0) * n) / 3)) < 0.01);
        d += straight ? `L${round(x3)} ${round(y3)}` : `C${pts.slice(k, k + 6).map(round).join(" ")}`;
      }
      return d + (closed ? "Z" : "");
    })
    .join("");
}

function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function apply(m: Matrix, pts: number[]): number[] {
  const out: number[] = [];
  for (let k = 0; k < pts.length; k += 2) out.push(m[0] * pts[k] + m[2] * pts[k + 1] + m[4], m[1] * pts[k] + m[3] * pts[k + 1] + m[5]);
  return out;
}

function parseTransform(value: string): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, raw] of value.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = raw.trim().split(/[\s,]+/).map(Number);
    const turn = ((v[0] ?? 0) * Math.PI) / 180;
    if (name === "matrix") m = multiply(m, v as Matrix);
    else if (name === "translate") m = multiply(m, [1, 0, 0, 1, v[0], v[1] ?? 0]);
    else if (name === "scale") m = multiply(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (name === "skewX") m = multiply(m, [1, 0, Math.tan(turn), 1, 0, 0]);
    else if (name === "skewY") m = multiply(m, [1, Math.tan(turn), 0, 1, 0, 0]);
    else if (name === "rotate") {
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      const spin: Matrix = [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), 0, 0];
      m = multiply(multiply(multiply(m, [1, 0, 0, 1, cx, cy]), spin), [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return m;
}
