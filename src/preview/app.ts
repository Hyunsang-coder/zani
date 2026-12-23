import { draw, textBox } from "../canvas.ts";
import { HOSE_JIGGLE, JIGGLE, compile, softness } from "../compile.ts";
import type { Doc } from "../doc.ts";
import type { Note } from "../file.ts";
import { bounds, contains } from "../path.ts";
import { Player, TICK, solo } from "../player.ts";
import type { Beat, Path, Problem, Source, SourcePart } from "../source.ts";
import { EASES, VERBS, numbered } from "../verbs.ts";
import { flipped, joints, matched, moved, owner, steers, still, together, uneven } from "./joints.ts";
import type { Edit, Joint } from "./joints.ts";
import { resume } from "./resume.ts";

interface Remote {
  file: string;
  source: Source | null;
  libraries: Record<string, Source>;
  problems: (Problem & { line: number })[];
  notes: Note[];
  canUndo: boolean;
}

const LIVE = "";
const BLUE = "#2747c9";
const RED = "#c62536";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const canvas = $<HTMLCanvasElement>("#motion");
const bench = $<HTMLCanvasElement>("#bench");
const spacing = $<HTMLCanvasElement>("#spacing");

let remote: Remote;
let loaded = "";
let checking: ReturnType<typeof setTimeout>;
let telling: ReturnType<typeof setTimeout>;
let source: Source;
let doc: Doc;
let player: Player;
let view = LIVE;
let time = 0;
let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let beat = -1;
let part = "";
let noting = false;
let draft: { at: [number, number]; part?: string } | null = null;
let message = "";
let dragging = false;
/** Whether the drawing at rest is shown beside the motion, with its joints. */
let rigging = false;
let rest: Player;
let dots: Joint[] = [];
/** The part of the canvas that the drawing at rest takes up, as [x, y, width, height]. */
let close = [0, 0, 1, 1];
/** Whether a person has zoomed in or moved the view, so that it stays there. */
let zoomed = false;
let pan: { from: [number, number]; view: number[]; moved: boolean } | null = null;
let under: Joint | undefined;
/** The joint being dragged. `from` and `to` are places of the pointer, and `to` waits for the next frame. A click without a drag selects `next`. */
let drag: { group: Joint[]; from: [number, number]; to?: [number, number]; edits: Edit[]; next?: string } | null = null;

const motionIndex = () => doc.motions.findIndex((m) => m.id === view);
const motion = () => doc.motions[motionIndex()];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string; pressed?: boolean } = {}, ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  const { class: className, pressed, ...rest } = props;
  Object.assign(node, rest);
  if (className) node.className = className;
  if (pressed !== undefined) node.setAttribute("aria-pressed", String(pressed));
  node.append(...children);
  return node;
}

// Loading and saving

async function refresh() {
  if (dragging) return;
  const text = await (await fetch("/state")).text();
  if (dragging || text === loaded) return;
  loaded = text;
  remote = JSON.parse(text);
  if (remote.source) recompile(remote.source);
  const error = remote.problems.find((p) => p.level === "error");
  message = error ? `Line ${error.line}: ${error.message}` : "";
  // Watching every motion for mistakes takes seconds on a big character, so it waits until the editing pauses.
  clearTimeout(checking);
  checking = setTimeout(async () => {
    const problems = await (await fetch("/problems")).json();
    if (loaded !== text || dragging || !doc) return;
    remote.problems = problems;
    render();
  }, 1000);
  if (doc) render();
  else $("#panel").replaceChildren(el("p", { class: "error" }, `${remote.file} can't be shown until this is fixed. ${message}`));
}

/** Rebuilds the character, keeping the last good one if the new source has mistakes. */
function recompile(next = source) {
  const result = compile(next, remote.libraries);
  if (!result.doc) {
    message = result.problems.find((p) => p.level === "error")!.message;
    return;
  }
  message = "";
  source = next;
  doc = result.doc;
  rest = new Player(still(doc));
  dots = placed();
  // The view stays where it is while a joint is on the move.
  if (!drag && !zoomed) close = closeUp();
  if (view !== LIVE && motionIndex() < 0) view = LIVE;
  if (view === LIVE) live(player && resume(doc, player));
  else seek(Math.min(time, motion().duration));
}

/** The joints there are to drag. An elbow counts only where a curl gathers. */
const placed = () => joints(source, rest, chosen()).filter((d) => d.kind !== "elbow" || softness(source, remote.libraries, source.parts.find((p) => p.id === d.part)!) < 1);

const within = (id: string | undefined, group: string): boolean => {
  const parent = source.parts.find((p) => p.id === id)?.parent;
  return !!parent && (parent === group || within(owner(parent), group));
};

/** Those on show. The many inside a head wait until someone looks closer or selects one of them. */
const onShow = () => dots.filter((d) => (!steers(d) || d.part === chosen()) && (zoomed || !within(d.part, "head") || d.part === chosen() || within(chosen(), "head")));

/** Where the drawing is at rest, with a margin. The room above it for jumps would only make the joints smaller. */
function closeUp() {
  const { minX, minY, maxX, maxY } = bounds(doc.parts.flatMap((p, i) => ((p.fill || p.stroke) && p.paths && rest.alpha[i] > 0.01 ? rest.outline(i) : [])));
  if (!(maxX > minX && maxY > minY)) return [0, 0, ...doc.size];
  const edge = Math.max(maxX - minX, maxY - minY) * 0.06;
  return [minX - edge, minY - edge, maxX - minX + 2 * edge, maxY - minY + 2 * edge];
}

/** Lets the character run by itself, with its controls following what taps change. */
function live(next = new Player(doc)) {
  player = next;
  player.onChange = (input, value) => {
    const control = document.getElementById(`input-${input}`) as HTMLInputElement;
    if (control.type === "checkbox") control.checked = !!value;
    else control.value = String(value);
  };
}

async function send(path: string, body: object) {
  const response = await fetch(path, { method: "POST", body: JSON.stringify(body) });
  const problem = response.ok ? "" : await response.text();
  // What was refused is still on show, so go back to what the file says.
  if (problem) loaded = "";
  await refresh();
  $("#saved").textContent = problem ? "" : path === "/undo" ? "Undone" : "Saved";
  clearTimeout(telling);
  telling = setTimeout(() => { $("#saved").textContent = ""; }, 2000);
  if (!problem) return;
  message = problem;
  renderPanel();
}

function seek(to: number) {
  time = to;
  player = new Player(solo(doc, motionIndex()));
  while (player.ticks * TICK < to - TICK / 2) player.step();
}

function show(next: string, at = 0) {
  view = next;
  beat = -1;
  if (!rigging) part = "";
  noting = false;
  draft = null;
  if (view === LIVE) live();
  else seek(at);
  render();
}

// Stage

function placement(on = canvas) {
  const { width, height } = on.getBoundingClientRect();
  const room = height - (view === LIVE ? $("#inputs").offsetHeight + 20 : 0);
  const [left, top, wide, tall] = on === bench ? close : [0, 0, ...doc.size];
  const scale = Math.min(width / wide, room / tall);
  return { width, height, scale, x: (width - wide * scale) / 2 - left * scale, y: (room - tall * scale) / 2 - top * scale };
}

let last = performance.now();
function frame(now: number) {
  const elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  requestAnimationFrame(frame);
  if (!doc) return;
  if (drag?.to) {
    const { group, from, to } = drag;
    drag.edits = moved(group, to[0] - from[0], to[1] - from[1]);
    drag.to = undefined;
    preview(drag.edits);
    under = dots.find((d) => d.part === under?.part && d.kind === under.kind && d.point === under.point);
    renderPanel();
  }
  if (view === LIVE) player.advance(elapsed);
  else if (playing) {
    const { duration, loop } = motion();
    const step = elapsed * Number($<HTMLSelectElement>("#speed").value);
    time += step;
    if (loop) {
      player.advance(step);
      time %= duration;
    } else if (time > duration + 0.4) seek(0);
    else player.advance(step);
  }
  paint();
  if (rigging) paintJoints();
}

/** Clears a canvas and draws the character on it. */
function sheet(on: HTMLCanvasElement, shown: Player) {
  const ctx = on.getContext("2d")!;
  const { width, height, scale, x, y } = placement(on);
  const ratio = devicePixelRatio;
  if (on.width !== Math.round(width * ratio) || on.height !== Math.round(height * ratio)) [on.width, on.height] = [Math.round(width * ratio), Math.round(height * ratio)];
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (on === bench) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, ...doc.size);
  draw(ctx, shown);
  return { ctx, scale };
}

/** The drawing at rest under its joints. Lines run along the bones, and squares steer the curve of the selected arm. */
function paintJoints() {
  const { ctx, scale } = sheet(bench, rest);
  const own = chosen();
  // The selected part goes on top, and the others step back.
  const steady = onShow().sort((a, b) => Number(a.part === own) - Number(b.part === own));
  ctx.fillStyle = "#ffffff8c";
  ctx.fillRect(0, 0, ...doc.size);
  const stroke = (pts: number[][], color: string, width: number, curve = false) => {
    for (const [ink, extra] of [["#ffffff", 2], [color, 0]] as const) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      if (curve) for (let k = 1; k < pts.length; k += 3) ctx.bezierCurveTo(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], pts[k + 2][0], pts[k + 2][1]);
      else for (const [px, py] of pts.slice(1)) ctx.lineTo(px, py);
      [ctx.strokeStyle, ctx.lineWidth] = [ink, (width + extra) / scale];
      ctx.stroke();
    }
  };
  const world = (id: string) => {
    const i = doc.parts.findIndex((p) => p.id === id);
    return [rest.world[i * 6 + 4], rest.world[i * 6 + 5]];
  };
  for (const p of source.parts) {
    const mine = dots.filter((d) => d.part === p.id);
    const ink = p.id === own ? BLUE : "#5b6573";
    ctx.globalAlpha = own && p.id !== own ? 0.4 : 1;
    const [pivot, tip] = ["pivot", "tip"].map((kind) => mine.find((d) => d.kind === kind)?.at);
    if (pivot && tip && steady.some((d) => d.part === p.id)) stroke([pivot, tip], ink, 2);
    if (p.limb) stroke([mine[0].at, world(`${p.id.replace("#", "1")}:lower`), world(p.limb.to.replace("#", "1"))], ink, 2);
    if (p.hose) {
      const line = mine.filter((d) => d.kind === "hose").map((d) => d.at);
      stroke(line, ink, 2, true);
      if (p.id === own) line.forEach((at, k) => k % 3 && stroke([at, line[k % 3 === 1 ? k - 1 : k + 1]], ink, 1));
    }
  }
  const lit = drag ? dots.filter((d) => drag!.group.some((g) => g.part === d.part && g.kind === d.kind && g.point === d.point)) : under ? together(under, dots) : [];
  for (const d of steady) {
    const size = (lit.includes(d) ? 7 : 5) / scale;
    ctx.globalAlpha = own && d.part !== own && !lit.includes(d) ? 0.4 : 1;
    ctx.beginPath();
    if (d.kind === "elbow") {
      for (const [dx, dy] of [[0, -1.5], [1.5, 0], [0, 1.5], [-1.5, 0]]) ctx.lineTo(d.at[0] + dx * size, d.at[1] + dy * size);
      ctx.closePath();
    } else if (steers(d)) ctx.rect(d.at[0] - size * 0.8, d.at[1] - size * 0.8, size * 1.6, size * 1.6);
    else ctx.arc(...d.at, size, 0, 7);
    ctx.fillStyle = d.part === own || lit.includes(d) ? BLUE : "#ffffff";
    ctx.strokeStyle = d.part === own || lit.includes(d) ? "#ffffff" : "#262b33";
    ctx.lineWidth = 1.5 / scale;
    ctx.fill();
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (!under) return;
  const names = under.kind === "elbow" ? `${under.part} bends here` : [...new Set(lit.map((d) => d.part))].join(", ");
  ctx.font = `600 ${13 / scale}px system-ui, sans-serif`;
  const wide = ctx.measureText(names).width;
  const left = Math.min(under.at[0] + 14 / scale, close[0] + close[2] - wide);
  ctx.lineWidth = 4 / scale;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#ffffff";
  ctx.strokeText(names, left, under.at[1] - 10 / scale);
  ctx.fillStyle = BLUE;
  ctx.fillText(names, left, under.at[1] - 10 / scale);
}

function paint() {
  const { ctx, scale } = sheet(canvas, player);
  ctx.lineWidth = 1.5 / scale;
  const selected = doc.parts.findIndex((p) => p.id === part);
  if (selected >= 0) {
    const [px, py] = [player.world[selected * 6 + 4], player.world[selected * 6 + 5]];
    ctx.strokeStyle = BLUE;
    const outline = doc.parts[selected].text ? textBox(ctx, player, selected) : player.outline(selected);
    if (outline.length) {
      const box = bounds(outline);
      ctx.strokeRect(box.minX - 3, box.minY - 3, box.maxX - box.minX + 6, box.maxY - box.minY + 6);
    }
    ctx.beginPath();
    ctx.arc(px, py, 5 / scale, 0, 7);
    ctx.moveTo(px - 9 / scale, py);
    ctx.lineTo(px + 9 / scale, py);
    ctx.moveTo(px, py - 9 / scale);
    ctx.lineTo(px, py + 9 / scale);
    ctx.stroke();
  }
  const marks = remote.notes.filter((n) => n.motion === view && n.at && Math.abs(n.time - time) < 0.06).map((n) => n.at!);
  if (draft) marks.push(draft.at);
  ctx.strokeStyle = RED;
  ctx.lineWidth = 2.5 / scale;
  for (const [mx, my] of marks) {
    ctx.beginPath();
    ctx.arc(mx, my, 16 / scale, 0, 7);
    ctx.stroke();
  }
  if (view !== LIVE) {
    const shown = Math.min(time, motion().duration);
    $("#clock").textContent = `${shown.toFixed(2)}s`;
    $("#head").style.left = `${(shown / motion().duration) * 100}%`;
  }
}

/** Where the pointer is on the character. */
function pointed(event: MouseEvent, on = canvas): [number, number] {
  const box = on.getBoundingClientRect();
  const { scale, x, y } = placement(on);
  return [(event.clientX - box.left - x) / scale, (event.clientY - box.top - y) / scale];
}

/** The joint nearest to a point, if one is in reach. Those of the selected part win when it is close. */
const jointAt = (at: [number, number]): Joint | undefined => jointsAt(at, 6)[0];

/** The joints in reach of a point, nearest first, with those of the selected part counted as this many pixels nearer. */
function jointsAt([x, y]: [number, number], favor = 0): Joint[] {
  const own = chosen();
  const { scale } = placement(bench);
  const far = (d: Joint) => Math.hypot(d.at[0] - x, d.at[1] - y);
  const rank = (d: Joint) => far(d) * scale - (d.part === own ? favor : 0);
  return onShow().filter((d) => far(d) * scale < 12).sort((a, b) => rank(a) - rank(b));
}

/** The entry in the file that the selected part comes from. */
const chosen = () => (part && source.parts[origin(part)]?.id) || "";

function select(id: string) {
  part = id;
  beat = -1;
  dots = placed();
  render();
}

/** The arm or leg that a drawing bends with, if it is one. Clicking a sleeve is after the arm, and clicking again after the sleeve. */
function carrier(id: string): string | undefined {
  const { bones = [] } = source.parts[origin(id)];
  const limbs = new Set((Array.isArray(bones) ? bones : Object.keys(bones)).map(owner).filter((b) => source.parts.some((p) => p.id === b && (p.hose || p.limb))));
  if (limbs.size === 1) return [...limbs][0];
  // The pieces of a drawing that came as a group, such as "footL-1" in "footL", turn as one.
  const { parent } = source.parts[origin(id)];
  return parent && new RegExp(`^${parent}-\\d+$`).test(id) ? parent : undefined;
}

bench.addEventListener("pointerdown", (event) => {
  if (!doc || drag) return;
  const at = pointed(event, bench);
  under = jointAt(at);
  if (!under) {
    pan = { from: [event.clientX, event.clientY], view: close, moved: false };
    bench.setPointerCapture(event.pointerId);
    return;
  }
  // Where joints crowd, such as both arms of someone seen from the side, each click goes on to the next part.
  const here = [...new Set(jointsAt(at).filter((d) => !steers(d)).map((d) => d.part))];
  const turn = here.indexOf(chosen());
  drag = { group: event.altKey ? [under] : together(under, dots), from: at, edits: [], next: turn >= 0 ? here[(turn + 1) % here.length] : undefined };
  dragging = true;
  bench.setPointerCapture(event.pointerId);
  // Of several parts that share the joint, the one that was selected stays so.
  const own = chosen();
  if (!drag.group.some((d) => d.part === own)) select(under.part);
});
bench.addEventListener("pointermove", (event) => {
  if (!doc) return;
  if (pan) {
    const [dx, dy] = [event.clientX - pan.from[0], event.clientY - pan.from[1]];
    if (!pan.moved && Math.hypot(dx, dy) < 4) return;
    pan.moved = zoomed = true;
    const { scale } = placement(bench);
    close = [pan.view[0] - dx / scale, pan.view[1] - dy / scale, pan.view[2], pan.view[3]];
    renderZoom();
    return;
  }
  const at = pointed(event, bench);
  if (!drag) under = jointAt(at);
  // A click is not a move.
  else if (drag.edits.length || Math.hypot(at[0] - drag.from[0], at[1] - drag.from[1]) * placement(bench).scale > 3) drag.to = at;
  bench.style.cursor = under ? "move" : "";
});
bench.addEventListener("pointerleave", () => {
  if (!drag) under = undefined;
});
bench.addEventListener("lostpointercapture", (event) => {
  if (pan) {
    const { moved: went } = pan;
    pan = null;
    if (!went) {
      const hit = doc.parts[rest.partAt(...pointed(event, bench))]?.id ?? "";
      const limb = hit && carrier(hit);
      select(limb && limb !== chosen() ? limb : hit);
    }
    return;
  }
  if (!drag) return;
  const { group, from, to, edits, next } = drag;
  drag = null;
  dragging = false;
  const last = to ? moved(group, to[0] - from[0], to[1] - from[1]) : edits;
  if (last.length) void send("/edit", last);
  else {
    if (next) select(next);
    under = jointAt(from);
    void refresh();
  }
});
/** Zooms the drawing at rest around a point that stays where it is. */
function zoom(by: number, [x, y]: [number, number] = [close[0] + close[2] / 2, close[1] + close[3] / 2]) {
  const whole = closeUp();
  const next = Math.min(whole[2], Math.max(whole[2] / 20, close[2] / by));
  const k = next / close[2];
  zoomed = next < whole[2];
  close = zoomed ? [x - (x - close[0]) * k, y - (y - close[1]) * k, close[2] * k, close[3] * k] : whole;
  renderZoom();
}
function renderZoom() {
  $("#fit").hidden = !zoomed;
}
bench.addEventListener("wheel", (event) => {
  event.preventDefault();
  if (doc && !drag && !pan) zoom(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), pointed(event, bench));
}, { passive: false });
$("#closer").addEventListener("click", () => zoom(1.5));
$("#fit").addEventListener("click", () => zoom(0));

addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !drag) return;
  drag = null;
  dragging = false;
  loaded = "";
  void refresh();
});

canvas.addEventListener("pointerdown", (event) => {
  if (!doc) return;
  const box = canvas.getBoundingClientRect();
  const at = pointed(event);
  if (view === LIVE) {
    player.tap(...at);
    return;
  }
  const text = doc.parts.findLastIndex((p, i) => p.text && player.alpha[i] > 0.01 && contains(textBox(canvas.getContext("2d")!, player, i), ...at));
  const hit = doc.parts[Math.max(text, player.partAt(...at))]?.id ?? "";
  if (noting) {
    noting = false;
    draft = { at, part: hit || undefined };
    const form = $("#write");
    render();
    form.style.left = `${Math.min(canvas.offsetLeft + event.clientX - box.left + 24, $("#stage").clientWidth - 250)}px`;
    form.style.top = `${Math.min(event.clientY - box.top, box.height - 130)}px`;
    form.querySelector("textarea")!.focus();
    return;
  }
  select(hit);
});

$<HTMLFormElement>("#write").addEventListener("submit", (event) => {
  event.preventDefault();
  const field = $<HTMLTextAreaElement>("#write textarea");
  const text = field.value.trim();
  if (!text || !draft) return;
  const note = { text, motion: view, time: Number(time.toFixed(3)), at: draft.at.map((v) => Math.round(v)), part: draft.part };
  field.value = "";
  draft = null;
  void send("/note", note);
});
$("#write .cancel").addEventListener("click", () => {
  draft = null;
  render();
});

// Timeline

/** The beats of the motion on show. A borrowed motion has them in the file it comes from. */
const beats = (): Beat[] => (source.motions?.[view] ?? Object.values(remote.libraries).find((l) => l.motions?.[view])?.motions![view])?.beats ?? [];

/** How long it takes until the last of a beat's numbered parts has had its turn. */
function spread(b: Beat): number {
  const row = (names: string[]) => Math.max(0, ...names.map((n) => n.split(".")[0]).filter((n) => n.endsWith("#")).map((n) => numbered(n, doc.parts.map((p) => p.id)).length - 1));
  const names = (of: Beat) => [...Object.keys(of.pose ?? {}), of.part ?? ""];
  return Math.abs(b.stagger ?? 0) * (row(names(b)) || row(beats().flatMap(names)));
}

/** The same start-time rule the compiler uses: each beat follows the one before it unless it says otherwise. */
function schedule(): { start: number; end: number; lane: number }[] {
  let clock = 0;
  const lanes: number[] = [];
  return beats().map((b) => {
    const start = b.at ?? clock;
    clock = start + (b.for ?? (b.do ? VERBS[b.do].for : b.pose ? 0.3 : 0)) + spread(b);
    let lane = lanes.findIndex((end) => end <= start + 1e-6);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = clock;
    return { start, end: clock, lane };
  });
}

function renderTimeline() {
  $("#time").hidden = view === LIVE;
  if (view === LIVE) return;
  $("#play").textContent = playing ? "Pause" : "Play";
  const { duration } = motion();
  const list = beats();
  const lanes: HTMLElement[] = [];
  schedule().forEach(({ start, end, lane }, i) => {
    lanes[lane] ??= el("div", { class: "lane" });
    const block = el("button", { class: "beat", pressed: i === beat, title: list[i].do ? VERBS[list[i].do].help : "Moves to a pose", onclick: () => {
      beat = beat === i ? -1 : i;
      part = "";
      render();
    } }, list[i].do ?? (list[i].pose ? "pose" : list[i].send ?? "look"));
    block.style.left = `${(start / duration) * 100}%`;
    block.style.width = `${(Math.min(end - start, duration - start) / duration) * 100}%`;
    lanes[lane].append(block);
  });
  $("#lanes").replaceChildren(...lanes);
  $("#pins").replaceChildren(...remote.notes.filter((n) => n.motion === view).map((n) => {
    const pin = el("div", { class: "pin" });
    pin.style.left = `${(n.time / duration) * 100}%`;
    return pin;
  }));
  drawSpacing(duration);
}

/** One bar per frame: how far the parts travel in it. Gaps are holds, and tall bars are impacts and quick moves. */
function drawSpacing(duration: number) {
  const run = new Player(solo(doc, motionIndex()));
  const count = Math.max(1, Math.round(duration * 60));
  const moved: number[] = [];
  let before = run.world.slice();
  for (let f = 0; f < count; f++) {
    run.step();
    run.step();
    let sum = 0;
    for (let o = 0; o < before.length; o += 6) sum += Math.hypot(run.world[o + 4] - before[o + 4], run.world[o + 5] - before[o + 5]);
    moved.push(sum / doc.parts.length);
    before = run.world.slice();
  }
  const { width, height } = spacing.getBoundingClientRect();
  [spacing.width, spacing.height] = [width * devicePixelRatio, height * devicePixelRatio];
  const ctx = spacing.getContext("2d")!;
  ctx.scale(devicePixelRatio, devicePixelRatio);
  ctx.fillStyle = "#8fa3bb";
  const top = Math.max(2, ...moved);
  moved.forEach((m, f) => {
    const h = Math.max(1, (m / top) * (height - 8));
    ctx.fillRect((f / count) * width, height - h, Math.max(1, width / count - 1), h);
  });
}

const track = $("#track");
track.addEventListener("pointerdown", (event) => {
  if ((event.target as HTMLElement).closest(".beat")) return;
  const move = (e: PointerEvent) => {
    const box = track.getBoundingClientRect();
    seek(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * motion().duration);
  };
  playing = false;
  $("#play").textContent = "Play";
  move(event);
  track.setPointerCapture(event.pointerId);
  track.addEventListener("pointermove", move);
  track.addEventListener("lostpointercapture", () => track.removeEventListener("pointermove", move), { once: true });
});

function togglePlay() {
  playing = !playing;
  if (playing && time >= motion().duration) seek(0);
  $("#play").textContent = playing ? "Pause" : "Play";
}
$("#play").addEventListener("click", togglePlay);
$("#rig").addEventListener("click", () => {
  rigging = !rigging;
  select("");
});
$("#undo").addEventListener("click", () => send("/undo", {}));
addEventListener("keydown", (event) => {
  if ((event.target as HTMLElement).closest("input, textarea, select, button") || view === LIVE) return;
  if (event.key === " ") togglePlay();
  else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    playing = false;
    seek(Math.min(motion().duration, Math.max(0, time + (event.key === "ArrowLeft" ? -1 : 1) / 60)));
    renderTimeline();
  } else return;
  event.preventDefault();
});
addEventListener("resize", () => renderTimeline());

// Panel

/** Shows a change straight away. It is saved when the control is let go. */
function preview(edits: Edit[]) {
  for (const { path, value } of edits) {
    let target = source as unknown as Record<string | number, unknown>;
    for (const key of path.slice(0, -1)) target = target[key] as Record<string | number, unknown>;
    target[path.at(-1)!] = value;
  }
  recompile();
  renderTimeline();
}

function slider(label: string, path: Path, value: number, min: number, max: number, step: number, wrap: (v: number) => unknown = (v) => v) {
  const range = el("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value), ariaLabel: label });
  const exact = el("input", { type: "number", step: String(step), value: String(value), ariaLabel: `${label}, exact value` });
  for (const input of [range, exact]) {
    const other = input === range ? exact : range;
    input.addEventListener("input", () => {
      if (input.value === "") return;
      dragging = true;
      other.value = input.value;
      preview([{ path, value: wrap(Number(input.value)) }]);
    });
    input.addEventListener("change", () => {
      dragging = false;
      if (input.value !== "") void send("/edit", [{ path, value: wrap(Number(input.value)) }]);
    });
  }
  return el("div", { class: "row" }, el("span", { title: label }, label), range, exact);
}

/** A color picker. It keeps the color's transparency, which the browser's picker can't show. */
function swatch(label: string, path: Path, value: string) {
  const input = el("input", { type: "color", value: value.slice(0, 7), ariaLabel: label });
  const full = () => input.value + value.slice(7);
  input.addEventListener("input", () => {
    dragging = true;
    preview([{ path, value: full() }]);
  });
  input.addEventListener("change", () => {
    dragging = false;
    void send("/edit", [{ path, value: full() }]);
  });
  return input;
}

const LABELS = { for: "Length", at: "Starts at", amount: "Amount", height: "Height", angle: "Angle", times: "Times", stagger: "Stagger" };

function beatPanel(): HTMLElement {
  const path: Path = ["motions", view, "beats", beat];
  const b: Beat = source.motions![view].beats![beat];
  const verb = b.do ? VERBS[b.do] : undefined;
  const section = el("section", {}, el("h2", {}, b.do ?? "pose"));
  if (verb) section.append(el("p", { class: "hint" }, verb.help));
  section.append(slider(LABELS.for, [...path, "for"], b.for ?? verb?.for ?? 0.3, 0.03, 3, 0.01));
  if (b.at !== undefined) section.append(slider(LABELS.at, [...path, "at"], b.at, 0, motion().duration, 0.01));
  if (b.stagger !== undefined) section.append(slider(LABELS.stagger, [...path, "stagger"], b.stagger, -0.5, 0.5, 0.01));
  const limits = { amount: [0, 0.6, 0.005], height: [0, Math.round(doc.size[1] / 2), 1], angle: [0, 60, 0.5], times: [0.5, 8, 0.5] } as const;
  for (const [name, fallback] of Object.entries(verb?.options ?? {}) as [keyof typeof limits, number][]) {
    const [min, max, step] = name === "amount" && b.do === "blink" ? [0, 1, 0.01] : limits[name];
    section.append(slider(LABELS[name], [...path, name], b[name] ?? fallback, min, max, step));
  }
  for (const [prop, value] of Object.entries(b.pose ?? {})) {
    if (typeof value === "string") {
      section.append(el("div", { class: "row" }, el("span", { title: prop }, prop), swatch(prop, [...path, "pose", prop], value.startsWith("$") ? source.colors![value.slice(1)] : value)));
      continue;
    }
    const kind = prop.split(".")[1];
    const far = Math.max(150, Math.round(Math.max(...doc.size) / 2));
    const [min, max, step] = kind === "rotate" || kind === "curl" ? [-180, 180, 1] : kind === "x" || kind === "y" ? [-far, far, 1] : kind.startsWith("scale") ? [0, 2, 0.01] : kind === "number" ? [Math.min(0, 2 * value), Math.max(100, 2 * value), 1] : [0, 1, 0.01];
    section.append(slider(prop, [...path, "pose", prop], value, min, max, step));
  }
  if (b.pose) {
    const names = Object.keys(EASES);
    const current = typeof b.ease === "string" ? b.ease : b.ease ? "custom" : "inOut";
    const select = el("select", { ariaLabel: "Ease", onchange: () => send("/edit", [{ path: [...path, "ease"], value: select.value }]) },
      ...(current === "custom" ? ["custom", ...names] : names).map((n) => el("option", { value: n, disabled: n === "custom" }, n)));
    select.value = current;
    section.append(el("div", { class: "row" }, el("span", {}, "Ease"), select));
  }
  return section;
}

/** The entry in the file that a part comes from: joints belong to their hose, a twin to the part it mirrors, and bar2 to "bar#". */
function origin(id: string): number {
  const own = id.split(":")[0];
  const i = source.parts.findIndex((p) => p.id === own);
  return i >= 0 ? i : source.parts.findIndex((p) => (p.mirror === "twin" && p.id === own.replace(/R$/, "L")) || p.id === own.replace(/\d+$/, "#"));
}

function partPanel(): HTMLElement {
  const i = origin(part);
  const p = source.parts[i];
  const [ox, oy] = p.offset ?? [0, 0];
  const path: Path = ["parts", i, "offset"];
  const parents = [];
  for (let q = source.parts.find((k) => k.id === p.parent); q; q = source.parts.find((k) => k.id === q!.parent)) parents.push(q.id);
  const section = el("section", {}, el("h2", {}, p.id));
  if (p.mirror === "twin") section.append(el("p", { class: "hint" }, "Its twin on the other side moves with it."));
  if (p.id.endsWith("#")) section.append(el("p", { class: "hint" }, "This changes all of them."));
  if (parents.length) {
    const line = el("p", { class: "hint" }, "Attached to ");
    parents.forEach((id, n) => line.append(n ? ", then " : "", el("button", { class: "link", onclick: () => select(id) }, id)));
    section.append(line);
  }
  if (rigging) section.append(el("p", { class: "hint" }, "This moves the whole part, with its joints and everything on it:"));
  section.append(
    slider("Move across", path, ox, -100, 100, 1, (v) => [v, source.parts[i].offset?.[1] ?? 0]),
    slider("Move down", path, oy, -100, 100, 1, (v) => [source.parts[i].offset?.[0] ?? 0, v]),
    ...(p.text ? [slider("Size", ["parts", i, "text", "size"], p.text.size, 1, Math.round(doc.size[1] / 2), 0.5)] : []),
  );
  return section;
}

/** Chooses what a part hangs on. It can't be anything that hangs on the part itself. */
function attachment(i: number, p: SourcePart): HTMLElement {
  const inside = (id?: string): boolean => !!id && (owner(id) === p.id || inside(source.parts.find((q) => q.id === owner(id))?.parent));
  const ids = source.parts.filter((q) => !q.limb && !inside(q.id)).map((q) => q.id);
  const now = p.parent ?? "";
  const select = el("select", { ariaLabel: "Moves with", onchange: () => send("/edit", [{ path: ["parts", i, "parent"], value: select.value || undefined }]) },
    ...["", ...(now && !ids.includes(now) ? [now] : []), ...ids].map((id) => el("option", { value: id }, id || "nothing")));
  select.value = now;
  return el("div", { class: "row" }, el("span", {}, "Moves with"), select);
}

/** How a part swings by itself after what it hangs on. */
function swing(i: number, p: SourcePart): HTMLElement[] {
  const path: Path = ["parts", i, "jiggle"];
  const box = el("input", { type: "checkbox", ariaLabel: "Swings", checked: !!p.jiggle, onchange: () => send("/edit", [{ path, value: box.checked || undefined }]) });
  const toggle = el("label", { class: "row" }, el("span", {}, "Swings"), box);
  if (!p.jiggle) return [toggle];
  const now = { ...(p.hose ? HOSE_JIGGLE : JIGGLE), ...(p.jiggle === true ? {} : p.jiggle) };
  const row = (label: string, key: keyof typeof now, max: number, step: number) => (p.jiggle === true
    ? slider(label, path, now[key], 0, max, step, (v) => ({ [key]: v }))
    : slider(label, [...path, key], now[key], 0, max, step));
  return [toggle, row("How much", "amount", 1, 0.01), row("At most", "limit", 90, 1), row("Stiffness", "stiffness", 500, 5), row("Damping", "damping", 40, 0.5)];
}

const JOINTS = { pivot: "Turns around", tip: "Far end", from: "Starts at", hose: "Curve", elbow: "Bends at" };

/** The joints of the selected part in numbers, and how its shape bends. */
function rigPanel(): HTMLElement {
  const i = origin(part);
  const p = source.parts[i];
  const section = el("section", {}, el("h2", {}, "Joints"));
  const all = dots.filter((d) => d.part === p.id);
  const own = all.filter((d) => d.kind !== "elbow");
  for (const d of own) {
    const name = d.kind !== "hose" ? JOINTS[d.kind] : d.point === 0 ? "Starts at" : d.point === d.line.length / 2 - 1 ? "Ends at" : d.point % 3 === 1 ? "Curve after" : d.point % 3 === 2 ? "Curve before" : "Passes";
    const field = (axis: 0 | 1) => {
      const input = el("input", { type: "number", step: "1", value: String(Math.round(d.own[axis] * 10) / 10), ariaLabel: `${name} ${d.point || ""} ${axis ? "down" : "across"}` });
      input.addEventListener("change", () => {
        if (input.value === "") return;
        const by = [0, 0];
        by[axis] = Number(input.value) - d.own[axis];
        const [a, b, c, e] = d.turn;
        void send("/edit", moved(together(d, dots), a * by[0] + c * by[1], b * by[0] + e * by[1]));
      });
      return input;
    };
    section.append(el("div", { class: "row point" }, el("span", {}, name), field(0), field(1)));
  }
  const along = [...new Set(own.flatMap((d) => together(d, dots)).map((d) => d.part))].filter((id) => id !== p.id);
  const links = (words: string, ids: string[]) => {
    const line = el("p", { class: "hint" }, words);
    ids.forEach((id, n) => line.append(n ? ", " : "", el("button", { class: "link", onclick: () => select(id) }, id)));
    return line;
  };
  if (along.length) section.append(links("Shares a joint with ", along), el("p", { class: "hint" }, "Hold Option or Alt while dragging to move this one alone."));
  if (p.hose) {
    if (all.length > own.length) section.append(slider(JOINTS.elbow, ["parts", i, "hose", "bend"], p.hose.bend ?? 0.5, 0, 1, 0.01));
    section.append(slider("Softness", ["parts", i, "hose", "soft"], softness(source, remote.libraries, p), 0, 1, 0.01));
  }
  if (p.limb) section.append(links("Ends at ", [p.limb.to]));
  const other = matched(source, dots, p.id);
  if (other.length) section.append(el("button", { class: "copy", onclick: () => send("/edit", other) }, "Match the other side"));
  if (p.limb?.bend !== 0 && p.limb) section.append(el("button", { class: "copy", onclick: () => send("/edit", flipped(source, p.id)) }, "Bend the other way"));
  if (p.bones) {
    const shares: Record<string, number> = Array.isArray(p.bones) ? Object.fromEntries(p.bones.map((id) => [id, 1])) : p.bones;
    const full = Object.values(shares).filter((v) => v === 1).length;
    section.append(links("Its shape bends with ", [...new Set(Object.keys(shares).map(owner))].filter((id) => source.parts.some((q) => q.id === id))));
    for (const [id, share] of Object.entries(shares)) {
      const row = Array.isArray(p.bones)
        ? slider(id, ["parts", i, "bones"], share, 0, 1, 0.05, (v) => ({ ...shares, [id]: v }))
        : slider(id, ["parts", i, "bones", id], share, 0, 1, 0.05);
      // One bone has to hold what the others leave.
      if (share === 1 && full === 1) row.querySelectorAll("input").forEach((input) => { input.disabled = true; });
      section.append(row);
    }
  }
  if (section.childElementCount === 1) section.append(el("p", { class: "hint" }, "It has none of its own and moves with what it is attached to."));
  section.append(attachment(i, p));
  if (p.jiggle || p.hose || (p.pivot && p.tip)) section.append(...swing(i, p));
  return section;
}

function renderPanel() {
  const sections: HTMLElement[] = [];
  if (message) sections.push(el("p", { class: "error", role: "alert" } as never, message));
  if (rigging) {
    if (part) sections.push(partPanel(), rigPanel());
    else sections.push(el("p", { class: "hint" }, "Drag a joint on the left and see on the right how it moves. Click a part to see its joints in numbers. Scroll to zoom in, which also shows the joints inside the head, and drag beside the joints to move the view. L and R are the left and right of the picture."));
    const odd = uneven(dots, close[3]);
    if (odd.length) {
      const line = el("p", {}, "Look at these first. They are not where the other side or the middle says: ");
      odd.forEach((id, n) => line.append(n ? ", " : "", el("button", { class: "link", onclick: () => select(id) }, id)));
      sections.push(el("section", {}, el("h2", {}, "May be wrong"), line));
    }
  }
  if (view !== LIVE) {
    const borrowed = !source.motions?.[view];
    if (borrowed && !rigging) {
      sections.push(el("section", {}, el("p", { class: "hint" }, "This motion is shared between characters. Give this one its own copy to change it."),
        el("button", { class: "copy", onclick: () => {
          beat = Math.max(0, beat);
          part = "";
          void send("/adopt", { motion: view });
        } }, "Adjust for this character")));
    }
    if (!borrowed && beat >= 0 && source.motions![view].beats?.[beat]) sections.push(beatPanel());
    else if (part && !rigging) sections.push(partPanel());
    else if (!borrowed && !rigging) sections.push(el("p", { class: "hint" }, "Select a beat in the timeline or a part of the character to adjust it."));
  }
  if (source.colors) {
    sections.push(el("section", {}, el("h2", {}, "Colors"), el("div", { class: "colors" }, ...Object.entries(source.colors).map(([name, value]) => {
      return el("label", {}, swatch(name, ["colors", name], value), name);
    }))));
  }
  const notes = el("section", {}, el("h2", {}, "Notes for the agent"));
  if (view !== LIVE) notes.append(el("button", { class: "add", pressed: noting, onclick: () => {
    noting = !noting;
    playing = false;
    beat = -1;
    render();
  } }, noting ? "Now click the spot on the character" : "Add a note to this frame"));
  else if (!remote.notes.length) notes.append(el("p", { class: "hint" }, "Open a motion above to leave a note on one of its frames."));
  notes.append(el("ul", {}, ...remote.notes.map((n) => el("li", { class: "note" },
    el("button", { class: "jump", onclick: () => { playing = false; show(n.motion, n.time); } }, n.text, el("small", {}, `${n.motion} at ${n.time.toFixed(2)}s${n.part ? ` on ${n.part}` : ""}`)),
    el("button", { class: "done", onclick: () => send("/done", { id: n.id }) }, "Done")))));
  sections.push(notes);
  const warnings = remote.problems.filter((p) => p.level !== "error");
  if (warnings.length) sections.push(el("section", {}, el("h2", {}, "Problems found"), el("ul", {}, ...warnings.map((p) => el("li", { class: p.level }, `${p.path[0] === "motions" ? `${p.path[1]}: ` : ""}${p.message} (line ${p.line})`)))));
  const focused = document.activeElement?.ariaLabel;
  $("#panel").replaceChildren(...sections);
  if (focused) [...document.querySelectorAll<HTMLElement>("#panel input, #panel select")].find((e) => e.ariaLabel === focused)?.focus();
}

function render() {
  document.title = `${source.name}, Zani preview`;
  $("#name").textContent = source.name;
  $<HTMLButtonElement>("#undo").disabled = !remote.canUndo;
  // A motion keeps its place in the row when it gets a copy of its own.
  const shared = Object.values(remote.libraries).flatMap((l) => Object.keys(l.motions ?? {}));
  const ids = doc.motions.map((m) => m.id).sort((a, b) => shared.indexOf(a) - shared.indexOf(b));
  $("#views").replaceChildren(...[LIVE, ...ids].map((id) => el("button", { pressed: view === id, onclick: () => show(id) }, id === LIVE ? "Live" : id)));
  $("#rig").setAttribute("aria-pressed", String(rigging));
  $("#stage").classList.toggle("rigging", rigging);
  $("#stage").classList.toggle("picking", noting);
  $("#write").hidden = !draft;
  $("#inputs").hidden = view !== LIVE;
  renderTimeline();
  renderPanel();
}

function renderInputs() {
  if (!doc) return;
  $("#inputs").replaceChildren(...doc.inputs.map((input) => {
    if (input.type === "trigger") return el("button", { onclick: () => player.fire(input.id) }, input.id);
    if (input.type === "text") {
      const words = el("input", { type: "text", value: player["texts"].get(input.id) ?? "" });
      words.addEventListener("input", () => player.set(input.id, words.value));
      return el("label", {}, input.id, words);
    }
    // As far as anything in the file asks for.
    const asked = [...doc.drives, ...doc.layers.flatMap((l) => l.states.flatMap((s) => s.when))].filter((d) => d.input === input.id);
    const single = asked.flatMap((d) => d.is ?? []);
    const told = [input.value, ...single, ...asked.flatMap((d) => ("from" in d && d.from) || ("above" in d && d.above) || []), ...doc.taps.flatMap(([, id, value]) => (id === input.id ? value ?? [] : []))];
    const control = input.type === "boolean"
      ? el("input", { type: "checkbox", id: `input-${input.id}`, checked: player.get(input.id) === 1 })
      : el("input", { type: "range", id: `input-${input.id}`, min: String(Math.min(0, ...told)), max: String(Math.max(...told) || 1), step: single.length ? "1" : "0.01", value: String(player.get(input.id)) });
    control.addEventListener("input", () => player.set(input.id, input.type === "boolean" ? control.checked : Number(control.value)));
    return el("label", {}, input.id, control);
  }));
}

await refresh();
renderInputs();
new EventSource("/events").onmessage = async () => {
  await refresh();
  if (view === LIVE && !dragging) renderInputs();
};
requestAnimationFrame(frame);
