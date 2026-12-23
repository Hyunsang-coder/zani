import { createCanvas } from "@napi-rs/canvas";
import { textBox } from "./canvas.ts";
import { PROPS } from "./compile.ts";
import { TRAVEL } from "./doc.ts";
import type { Doc } from "./doc.ts";
import { bounds, contains } from "./path.ts";
import type { Box } from "./path.ts";
import { Player, TICK, solo } from "./player.ts";
import type { Problem, Rig } from "./source.ts";

const STEP = 2;
const FRAME = STEP * TICK;
const ruler = createCanvas(1, 1).getContext("2d") as unknown as CanvasRenderingContext2D;
const outlineOf = (player: Player, i: number) => (player.doc.parts[i].text ? textBox(ruler, player, i) : player.outline(i));

/**
 * Plays every motion, and every trigger through the live state machine, looking
 * for mistakes that are hard to see in still frames.
 */
export function checkMotion(doc: Doc, rig: Rig = {}): Problem[] {
  const problems: Problem[] = [];
  const find = (id: string) => doc.parts.findIndex((p) => p.id === id);
  const planted = (rig.feet ?? []).map(find);

  doc.motions.forEach((motion, m) => {
    const report = (message: string) => problems.push({ level: "warning", path: ["motions", motion.id], message });
    const run = watch(new Player(solo(doc, m)), motion.duration);
    offCanvas(doc, run, report);
    jumps(doc, run, report);
    slides(doc, run, planted, report);
    stretches(doc, run, report);
    gaps(doc, run, report);
    if (motion.loop) loops(doc, m, report);
    const hint = (message: string) => problems.push({ level: "hint", path: ["motions", motion.id], message });
    if (!motion.loop && rig.root !== undefined) windUp(doc, run, find(rig.root), hint);
    twins(doc, run, hint);
    hides(doc, run, hint);
  });

  for (const layer of doc.layers) {
    const triggers = [...new Set([...layer.on, ...layer.states.flatMap((s) => s.on)].map((o) => o.input))];
    const firsts = new Map(triggers.map((t) => [t, watch(new Player(doc), 1.8, [[0.3, t]])]));
    const usual = doc.parts.map((_, i) => Math.max(...[...firsts.values()].map((run) => fastest(run, i).speed)));
    // A tail that a layer of its own is wagging goes on doing so, on top of whatever this layer does.
    const besides = new Set(doc.layers.filter((l) => l !== layer).flatMap((l) => l.states.flatMap((s) => doc.motions[s.motion]?.tracks.map((t) => doc.slots[t.slot].part) ?? [])));
    const apart = doc.parts.map((_, i) => {
      for (let k = i; k >= 0; k = doc.parts[k].parent) if (besides.has(k)) return true;
      return false;
    });
    for (const trigger of triggers) {
      const report = (when: string) => (text: string) => {
        const message = `with "${trigger}" ${when}: ${text}`;
        // Every layer plays along, so a second one that hears the same trigger would find the same thing.
        if (!problems.some((p) => p.message === message)) problems.push({ level: "warning", path: ["layers", layer.id], message });
      };
      const before = problems.length;
      jumps(doc, firsts.get(trigger)!, report("fired from the start state"));
      let worst = { ratio: 1.5, part: -1, time: 0, when: "" };
      // Interrupt every reaction with this one, at several awkward moments.
      for (const first of triggers) for (const wait of [0.17, 0.43, 0.6]) {
        const when = `fired ${wait}s after "${first}"`;
        const run = watch(new Player(doc), 1.8, [[0.3, first], [0.3 + wait, trigger]]);
        if (problems.length === before) jumps(doc, run, report(when));
        for (const i of doc.order) {
          const { speed, time } = fastest(run, i, true);
          const own = apart[i] ? fastest(firsts.get(first)!, i).speed : 0;
          const ratio = speed / Math.max(usual[i] + own, Math.max(...doc.size) * 0.01);
          if (ratio > worst.ratio * 1.01) worst = { ratio, part: i, time, when };
        }
      }
      if (worst.part >= 0 && problems.length === before)
        report(worst.when)(`"${doc.parts[worst.part].id}" is yanked back ${worst.ratio.toFixed(1)} times faster than it normally moves, at ${at(worst.time)}. Give the state it goes to a longer "fade" (0.3 suits a jump), or leave the trigger out of states that shouldn't be interrupted`);
    }
  }
  return problems;
}

interface Watched {
  times: number[];
  /** [frame][part] = pivot x, pivot y, and the matrix's x axis. */
  world: Float64Array[];
  stretch: number[][];
  /** [frame][part] = whether the part itself is drawn. */
  shown: boolean[][];
  /** [frame][part] = whether it or anything in it is drawn. */
  seen: boolean[][];
  /** [frame][part] = outline, for visible parts. Slow to work out, so only for a motion on its own. */
  outlines: number[][][][];
}

export type Event = [time: number, trigger: string, value?: number | string];

function watch(player: Player, seconds: number, events: Event[] = []): Watched {
  const run: Watched = { times: [], world: [], stretch: [], shown: [], seen: [], outlines: [] };
  const queue = [...events];
  const count = Math.round(seconds / FRAME);
  for (let f = 0; f <= count; f++) {
    const time = f * FRAME;
    run.times.push(time);
    run.world.push(player.world.slice());
    run.stretch.push([...player.stretch]);
    const shown = player.doc.parts.map((_, i) => isShown(player, i));
    run.shown.push(shown);
    const seen = [...shown];
    for (const i of player.doc.order.toReversed()) if (seen[i] && player.doc.parts[i].parent >= 0) seen[player.doc.parts[i].parent] = true;
    run.seen.push(seen);
    if (!events.length) run.outlines.push(shown.map((s, i) => (s ? outlineOf(player, i) : [])));
    while (queue.length && queue[0][0] <= time + 1e-9) player.fire(queue.shift()![1]);
    for (let k = 0; k < STEP; k++) player.step();
  }
  return run;
}

/** Whether anything of a part is drawn: it may be clear, cut short, shrunk to nothing, only there to clip to, or outside what it is clipped to. */
function isShown(player: Player, i: number): boolean {
  const { paths, text, fill, stroke, clip } = player.doc.parts[i];
  if (!(paths || text) || !(fill || stroke) || player.alpha[i] <= 0.01) return false;
  const [a, b, c, d] = player.world.subarray(i * 6, i * 6 + 4);
  if (Math.abs(a * d - b * c) < 1e-6 || (!fill && player.trimmed(i)?.length === 0)) return false;
  if (!clip) return true;
  const own = bounds(outlineOf(player, i));
  const pen = player.strokeWidth(i) / 2;
  const [w, h] = player.doc.size;
  return clip.every((c) => {
    const window = bounds(player.outline(c));
    return own.minX - pen < Math.min(window.maxX, w) && own.maxX + pen > Math.max(window.minX, 0) && own.minY - pen < Math.min(window.maxY, h) && own.maxY + pen > Math.max(window.minY, 0);
  });
}

/** With `seen`, leaves out what happens while nobody can see it. */
function fastest(run: Watched, part: number, seen = false): { speed: number; time: number } {
  let best = { speed: 0, time: 0 };
  for (let f = 1; f < run.world.length; f++) {
    if (seen && (!run.seen[f - 1][part] || !run.seen[f][part])) continue;
    const [a, b] = [run.world[f - 1], run.world[f]];
    const speed = Math.hypot(b[part * 6 + 4] - a[part * 6 + 4], b[part * 6 + 5] - a[part * 6 + 5]);
    if (speed > best.speed) best = { speed, time: run.times[f] };
  }
  return best;
}

type Report = (message: string) => void;
const at = (t: number) => `${t.toFixed(2)}s`;

function offCanvas(doc: Doc, run: Watched, report: Report) {
  const [w, h] = doc.size;
  const worst = new Map<string, { by: number; part: string; time: number; text: boolean }>();
  run.outlines.forEach((parts, f) =>
    parts.forEach((outline, i) => {
      if (!outline.length || doc.parts[i].clip) return;
      const box = bounds(outline);
      const over = { left: -box.minX, top: -box.minY, right: box.maxX - w, bottom: box.maxY - h };
      for (const [side, by] of Object.entries(over))
        if (by > 1 && by > (worst.get(side)?.by ?? 0)) worst.set(side, { by, part: doc.parts[i].id, time: run.times[f], text: !!doc.parts[i].text });
    }),
  );
  for (const [side, { by, part, time, text }] of worst) {
    const room = Math.ceil(by / 10 + 1) * 10;
    const more = side === "top" || side === "left" ? ` and give every part without a parent an "offset" of ${side === "top" ? `[0, ${room}]` : `[${room}, 0]`}` : "";
    report(`"${part}" goes ${Math.round(by)} units past the ${side} edge of the canvas at ${at(time)}. ${text ? `Give the text a "width" to shrink into. ` : ""}To make room, add ${room} to the ${side === "top" || side === "bottom" ? "height" : "width"} in "size"${more}. If it is meant to leave, give it a "clip" to leave through`);
  }
}

/** The box that everything stays inside, whatever it plays. */
export function reach(doc: Doc): Box {
  return bounds(doc.motions.flatMap((motion, m) => watch(new Player(solo(doc, m)), motion.duration).outlines.flatMap((parts) => parts.filter((_, i) => !doc.parts[i].clip).flat())));
}

/** A jump is one frame of large movement with little on either side. */
function jumps(doc: Doc, run: Watched, report: Report) {
  const limit = Math.max(...doc.size) * 0.03;
  const moved = (f: number, o: number) => {
    const [a, b] = [run.world[f - 1], run.world[f]];
    return Math.hypot(b[o + 4] - a[o + 4], b[o + 5] - a[o + 5]) + 40 * Math.hypot(b[o] - a[o], b[o + 1] - a[o + 1]);
  };
  const seen = new Set<number>();
  for (let f = 2; f < run.world.length - 1; f++) {
    for (const i of doc.order) {
      if (seen.has(i)) continue;
      const step = moved(f, i * 6);
      if (step < limit || moved(f - 1, i * 6) > step / 4 || moved(f + 1, i * 6) > step / 4) continue;
      if (!run.seen[f - 1][i] || !run.seen[f][i]) continue;
      // A child carried by a jumping parent is not a second problem.
      if (![...seen].some((s) => isUnder(doc, i, s))) report(`"${doc.parts[i].id}" jumps in a single frame at ${at(run.times[f])}. Give it time to get there, or add an ease`);
      seen.add(i);
    }
  }
}

function slides(doc: Doc, run: Watched, planted: number[], report: Report) {
  for (const i of planted) {
    const o = i * 6;
    const ground = run.world[0][o + 5];
    let slide = 0;
    let from = 0;
    let sunk = 0;
    for (let f = 1; f < run.world.length; f++) {
      const [x, y, px] = [run.world[f][o + 4], run.world[f][o + 5], run.world[f - 1][o + 4]];
      sunk = Math.max(sunk, y - ground);
      if (Math.abs(y - ground) < 1 && Math.abs(x - px) > 0.2) {
        if (!slide) from = run.times[f - 1];
        slide += Math.abs(x - px);
      }
    }
    if (slide > Math.max(3, Math.max(...doc.size) * 0.004)) report(`"${doc.parts[i].id}" slides ${Math.round(slide)} units along the ground from ${at(from)}. Lift it to move it, or keep it still`);
    if (sunk > 2) report(`"${doc.parts[i].id}" sinks ${Math.round(sunk)} units below the ground`);
  }
}

function stretches(doc: Doc, run: Watched, report: Report) {
  doc.limbs.forEach((limb, n) => {
    const worst = run.stretch.reduce((best, s, f) => (s[n] > run.stretch[best][n] ? f : best), 0);
    const by = run.stretch[worst][n];
    if (by > 1.35) report(`the limb to "${doc.parts[limb.target].id}" is stretched to ${Math.round(by * 100)}% of its length at ${at(run.times[worst])}. Move its two ends closer together`);
  });
}

/** A part whose pivot starts inside its parent's shape should stay there. */
function gaps(doc: Doc, run: Watched, report: Report) {
  doc.parts.forEach((part, i) => {
    const parent = part.parent;
    if (parent < 0 || !part.paths || !doc.parts[parent].fill || part.skin || part.limb !== undefined) return;
    const inside = (f: number) => {
      const outline = run.outlines[f][parent];
      return !outline.length || contains(outline, run.world[f][i * 6 + 4], run.world[f][i * 6 + 5]);
    };
    if (!inside(0)) return;
    const f = run.times.findIndex((_, k) => !inside(k));
    if (f > 0) report(`"${part.id}" comes away from "${doc.parts[parent].id}" at ${at(run.times[f])}`);
  });
}

function loops(doc: Doc, m: number, report: Report) {
  const { tracks } = doc.motions[m];
  const value = (part: number, code: number, which: 0 | -1) => tracks.find((t) => doc.slots[t.slot].part === part && doc.slots[t.slot].prop === code)?.keys.at(which)!.v ?? 0;
  /** A line with nothing drawn looks the same wherever it starts. */
  const empty = (part: number, which: 0 | -1) => value(part, 6, which) >= 1 + value(part, 7, which);
  /** What nobody sees may jump back to where it began. */
  const hidden = (part: number, which: 0 | -1) => doc.parts[part].opacity + value(part, 5, which) <= 0;
  const open = new Map<number, string[]>();
  for (const { slot, keys } of tracks) {
    const [first, last] = [keys[0].v, keys.at(-1)!.v];
    const { part, prop } = doc.slots[slot];
    if (prop === 2 && Math.abs((last - first) % 360) < 0.5) continue;
    if (prop === TRAVEL && doc.parts[part].route!.closed && Math.abs(last - first - Math.round(last - first)) < 0.01) continue;
    if ((prop === 6 || prop === 7) && empty(part, 0) && empty(part, -1)) continue;
    if (prop !== 5 && hidden(part, 0) && hidden(part, -1)) continue;
    const size = prop <= 1 ? 1 : prop === 2 ? 0.5 : 0.01;
    if (Math.abs(first - last) > size) open.set(part, [...(open.get(part) ?? []), PROPS[prop] ?? "shape or color"]);
  }
  for (const [part, props] of open) report(`doesn't loop cleanly: ${props.map((prop) => `"${doc.parts[part].id}" ${prop}`).join(" and ")} ends away from where it starts. Finish with a settle or a matching pose`);
}

/** A leap that comes from nowhere: the body rises fast, and nothing sank first. */
function windUp(doc: Doc, run: Watched, root: number, hint: Report) {
  const y = run.world.map((w) => w[root * 6 + 5]);
  const size = doc.size[1];
  const across = Math.round(0.25 / FRAME);
  const f = y.findIndex((v, k) => k >= across && y[k - across] - v > size * 0.06);
  if (f < 0) return;
  let off = f;
  while (off > 0 && y[off - 1] > y[off] + size * 1e-4) off--;
  const top = (k: number) => Math.min(...run.outlines[k].filter((o) => o.length).map((o) => bounds(o).minY));
  const before = run.outlines.slice(Math.max(0, off - Math.round(0.5 / FRAME)), off + 1).map((_, k) => top(Math.max(0, off - Math.round(0.5 / FRAME)) + k));
  if (Math.max(...before) - Math.min(before[0], top(0)) < size * 0.01)
    hint(`leaps at ${at(run.times[off])} without winding up. Crouch first with "anticipate", so that the jump has something to push from`);
}

/** Two arms that mirror each other all the way through look like a machine's. */
function twins(doc: Doc, run: Watched, hint: Report) {
  doc.parts.forEach(({ id }, l) => {
    const match = /^(arm|paw|wing)L(:end)?$/.exec(id);
    if (!match || (!match[2] && doc.parts.some((p) => p.id === `${id}:end`))) return;
    const r = doc.parts.findIndex((p) => p.id === `${match[1]}R${match[2] ?? ""}`);
    if (r < 0) return;
    const angle = (f: number, i: number) => {
      const w = run.world[f];
      let p = doc.parts[i].parent;
      while (p >= 0 && doc.parts[p].id.includes(":")) p = doc.parts[p].parent;
      const own = Math.atan2(w[i * 6 + 1], w[i * 6]);
      return p < 0 ? own : own - Math.atan2(w[p * 6 + 1], w[p * 6]);
    };
    const turn = (f: number, i: number) => Math.sin(angle(f, i) - angle(0, i));
    const frames = run.world.map((_, f) => f);
    const swing = Math.max(...frames.map((f) => Math.abs(turn(f, l))));
    if (swing > 0.35 && frames.every((f) => Math.abs(turn(f, l) + turn(f, r)) < 0.02))
      hint(`"${match[1]}L" and "${match[1]}R" do the same thing at the same time all the way through. Start one a little later, or bend it differently`);
  });
}

/** A raised hand that slips behind a large head can't be seen waving. */
function hides(doc: Doc, run: Watched, hint: Report) {
  const head = doc.parts.findIndex((p) => p.id === "head");
  if (head < 0) return;
  for (const side of ["L", "R"]) {
    const hand = doc.parts.findIndex((p) => p.id === `hand${side}`);
    if (hand < 0) continue;
    const own = doc.parts.flatMap((p, i) => (p.fill && (i === hand || isUnder(doc, i, hand)) ? [i] : []));
    if (!own.length) continue;
    const over = doc.parts.flatMap((p, i) => (p.fill && i > Math.max(...own) && (i === head || isUnder(doc, i, head)) ? [i] : []));
    const hidden = (f: number) => {
      const points = own.flatMap((i) => run.outlines[f][i].flatMap((c) => c.flatMap((x, k) => (k % 2 ? [] : [[x, c[k + 1]]]))));
      const covers = over.map((i) => run.outlines[f][i]).filter((o) => o.length);
      // A sliver that still shows doesn't make it readable.
      return points.length > 0 && points.filter(([x, y]) => covers.some((o) => contains(o, x, y))).length >= 0.75 * points.length;
    };
    if (hidden(0)) continue;
    const frames = run.times.flatMap((_, f) => (hidden(f) ? [f] : []));
    // Passing behind it is fine. Staying there isn't.
    if (frames.length * FRAME > 0.1)
      hint(`"hand${side}" is out of sight behind the head for ${(frames.length * FRAME).toFixed(1)}s, first at ${at(run.times[frames[0]])}. Lower the "rotate" and "curl" of "arm${side}" there, or add some "stretch"`);
  }
}

function isUnder(doc: Doc, i: number, ancestor: number): boolean {
  for (let p = doc.parts[i].parent; p >= 0; p = doc.parts[p].parent) if (p === ancestor) return true;
  return false;
}
