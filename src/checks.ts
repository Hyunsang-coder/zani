import { createCanvas } from "@napi-rs/canvas";
import { textBox } from "./canvas.ts";
import { PROPS } from "./compile.ts";
import type { Slows } from "./compile.ts";
import { TRAVEL, X, Y } from "./doc.ts";
import type { Doc } from "./doc.ts";
import { bounds, contains, flatten } from "./path.ts";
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
export function checkMotion(doc: Doc, rig: Rig = {}, slows: Slows = new Map()): Problem[] {
  const problems: Problem[] = [];
  const find = (id: string) => doc.parts.findIndex((p) => p.id === id);
  const planted = (rig.feet ?? []).map(find);

  doc.motions.forEach((motion, m) => {
    const report = (message: string) => problems.push({ level: "warning", path: ["motions", motion.id], message });
    const run = watch(new Player(solo(doc, m)), motion.duration);
    offCanvas(doc, motion, run, report);
    jumps(doc, run, report);
    stretches(doc, run, report);
    gaps(doc, run, report);
    if (motion.loop) loops(doc, m, report);
    // What holds for a step with one foot holds for the other, and once is enough.
    const hint = (message: string) => problems.some((p) => p.message === message) || problems.push({ level: "hint", path: ["motions", motion.id], message });
    slides(doc, m, run, planted, slows.get(motion.id), report, hint);
    if (!motion.loop && rig.root !== undefined) windUp(doc, run, find(rig.root), hint);
    twins(doc, run, hint);
    hides(doc, run, hint);
  });

  for (const layer of doc.layers) {
    astray(doc, layer, problems);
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

/** What a key moves that holds and then switches. It is how a wave starts over, and how a cloud gets back to the other side. */
const startOver = (doc: Doc, motions: Doc["motions"]) =>
  new Set(motions.flatMap((m) => m.tracks.filter(({ slot, keys }) => doc.slots[slot].prop <= 1 && keys.some((k, n) => n && k.e?.length === 0 && k.v !== keys[n - 1].v)).map(({ slot }) => doc.slots[slot].part)));

function offCanvas(doc: Doc, motion: Doc["motions"][number], run: Watched, report: Report) {
  const [w, h] = doc.size;
  const worst = new Map<string, { by: number; part: string; time: number; text: boolean }>();
  const past = (outline: number[][]) => {
    const box = bounds(outline);
    return { left: -box.minX, top: -box.minY, right: box.maxX - w, bottom: box.maxY - h };
  };
  const rest = atRest(doc);
  // What is drawn over an edge, such as a hill that can slide, or goes right out of the picture, is meant to.
  const drawn = doc.parts.map((p, i) => (p.paths ? past(outlineOf(rest, i)) : undefined));
  const gone = doc.parts.map((_, i) => run.outlines.some((parts) => {
    if (!parts[i].length) return false;
    const { left, top, right, bottom } = past(parts[i]);
    return Math.min(left, right) < -w || Math.min(top, bottom) < -h;
  }));
  const passing = [...startOver(doc, motion.loop ? [motion] : [])];
  run.outlines.forEach((parts, f) =>
    parts.forEach((outline, i) => {
      if (!outline.length || doc.parts[i].clip || gone[i] || passing.some((p) => p === i || isUnder(doc, i, p))) return;
      for (const [side, by] of Object.entries(past(outline)) as [keyof NonNullable<(typeof drawn)[number]>, number][])
        if (by > 1 && !((drawn[i]?.[side] ?? 0) > 1) && by > (worst.get(side)?.by ?? 0)) worst.set(side, { by, part: doc.parts[i].id, time: run.times[f], text: !!doc.parts[i].text });
    }),
  );
  for (const [side, { by, part, time, text }] of worst) {
    const room = Math.ceil(by / 10 + 1) * 10;
    const more = side === "top" || side === "left" ? ` and give every part without a parent an "offset" of ${side === "top" ? `[0, ${room}]` : `[${room}, 0]`}` : "";
    report(`"${part}" goes ${Math.round(by)} units past the ${side} edge of the canvas at ${at(time)}. ${text ? `Give the text a "width" to shrink into. ` : ""}To make room, add ${room} to the ${side === "top" || side === "bottom" ? "height" : "width"} in "size"${more}. If it is meant to leave, give it a "clip" to leave through`);
  }
}

/** Everything where it was drawn, with nothing playing. */
const atRest = (doc: Doc) => new Player({ ...doc, layers: [], drives: [] });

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
  // A key that switches says that this is meant.
  const seen = startOver(doc, doc.motions);
  for (let f = 2; f < run.world.length - 1; f++) {
    for (const i of doc.order) {
      if (seen.has(i) || [...seen].some((s) => isUnder(doc, i, s))) continue;
      const step = moved(f, i * 6);
      if (step < limit || moved(f - 1, i * 6) > step / 4 || moved(f + 1, i * 6) > step / 4) continue;
      if (!run.seen[f - 1][i] || !run.seen[f][i]) continue;
      report(`"${doc.parts[i].id}" jumps in a single frame at ${at(run.times[f])}. Give it time to get there, or add an ease`);
      seen.add(i);
    }
  }
}

/** What a foot stands on: points of its outline, and of everything in it, around its pivot. */
function soleOf(doc: Doc, rest: Player, foot: number): number[][] {
  const [a, b, c, d, x, y] = rest.world.subarray(foot * 6, foot * 6 + 6);
  const size = a * d - b * c;
  const points = doc.parts.flatMap(({ paths }, i) => (paths && (i === foot || isUnder(doc, i, foot)) ? rest.outline(i).flatMap((contour) => {
    const pts = flatten(contour);
    return Array.from({ length: pts.length / 2 }, (_, k) => [pts[k * 2] - x, pts[k * 2 + 1] - y]);
  }) : []));
  return size && points.length ? points.map(([px, py]) => [(d * px - c * py) / size, (a * py - b * px) / size]) : [[0, 0]];
}

function slides(doc: Doc, m: number, run: Watched, planted: number[], slowing: ReturnType<Slows["get"]>, report: Report, hint: Report) {
  const rest = atRest(doc);
  const feet = planted.map((i) => {
    const sole = soleOf(doc, rest, i);
    const point = (world: Float64Array, [x, y]: number[]) => {
      const [a, b, c, d, e, f] = world.subarray(i * 6, i * 6 + 6);
      return [a * x + c * y + e, b * x + d * y + f];
    };
    const lowest = (world: Float64Array) => sole.reduce((low, p) => (point(world, p)[1] > point(world, low)[1] ? p : low));
    const ground = point(rest.world, lowest(rest.world))[1];
    let sunk = 0;
    const slips: { time: number; by: number; turning: boolean }[] = [];
    for (let f = 1; f < run.world.length; f++) {
      const low = lowest(run.world[f]);
      const [x, y] = point(run.world[f], low);
      // A foot that turns where it stands dips a corner, which hardly shows.
      const whole = run.world[f][i * 6 + 5] - rest.world[i * 6 + 5];
      sunk = Math.max(sunk, y - ground > Math.max(...doc.size) * 0.012 ? y - ground : whole);
      const [px, py] = point(run.world[f - 1], low);
      if (Math.abs(y - ground) < 1 && Math.abs(py - ground) < 1) slips.push({ time: run.times[f - 1], by: x - px, turning: Math.abs(run.world[f][i * 6 + 1] - run.world[f - 1][i * 6 + 1]) > 1e-4 });
    }
    return { id: doc.parts[i].id, sunk, slips };
  });
  // On a walk that stays in its place, the ground is what goes back, as steadily as the feet on it.
  const pace = feet.flatMap(({ slips }) => slips.map(({ by }) => by)).toSorted((a, b) => a - b);
  const usual = pace[pace.length >> 1] ?? 0;
  const walks = doc.motions[m].loop && Math.abs(usual) > 0.2 && pace.filter((by) => Math.abs(by - usual) < Math.abs(usual) * 0.2).length > pace.length * 0.7;
  const speed = walks ? usual : 0;
  const pacing = (t: number) => {
    if (!slowing) return speed;
    const done = Math.min(1, Math.max(0, (t + FRAME / 2 - slowing.at) / slowing.time));
    return ((2 * slowing.distance) / slowing.time) * FRAME * (slowing.starts ? done : 1 - done);
  };
  const { duration } = doc.motions[m];
  // The next motion carries on from there.
  const over = slowing?.starts ? slowing.at + slowing.time - FRAME / 2 : Infinity;
  const distance = Math.round((Math.abs(speed) / FRAME) * duration);
  for (const { id, sunk, slips } of feet) {
    const off = slips.filter(({ time, by }) => time < over && Math.abs(by - pacing(time)) > Math.max(0.2, Math.abs(pacing(time)) * 0.2));
    const slide = off.reduce((sum, { time, by }) => sum + Math.abs(by - pacing(time)), 0);
    // Nor does it show how far the toes go while the heel comes up, which depends on how high the ankle is.
    const least = Math.max(...doc.size) * (off.every(({ turning }) => turning) ? 0.012 : 0.004);
    if (slide > Math.max(3, least, distance * 0.06)) report(`"${id}" slides ${Math.round(slide)} units along the ground from ${at(off[0].time)}. Lift it to move it, or keep it still`);
    if (sunk > 2) report(`"${id}" sinks ${Math.round(sunk)} units below the ground`);
  }
  if (walks) hint(`walks in its place. The ground should go ${speed < 0 ? "left" : "right"} by ${distance} units every ${duration}s, or the whole picture the other way`);
  if (slowing?.starts) hint(`sets off. The ground should go ${slowing.distance < 0 ? "left" : "right"} by ${Math.round(Math.abs(slowing.distance))} units and get up to speed evenly in ${slowing.time.toFixed(2)}s, which is a state with "fade": ${slowing.time.toFixed(2)}`);
  else if (slowing) hint(`comes to a stand. The ground should go ${slowing.distance < 0 ? "left" : "right"} by another ${Math.round(Math.abs(slowing.distance))} units and slow down evenly for ${slowing.time.toFixed(2)}s, which is a state with "speed": 0 and "fade": ${slowing.time.toFixed(2)}`);
}

function stretches(doc: Doc, run: Watched, report: Report) {
  doc.limbs.forEach((limb, n) => {
    const worst = run.stretch.reduce((best, s, f) => (s[n] > run.stretch[best][n] ? f : best), 0);
    const by = run.stretch[worst][n];
    // One without a joint is there to stretch.
    if (by > (limb.bend ? 1.35 : 1.8)) report(`the limb to "${doc.parts[limb.target].id}" is stretched to ${Math.round(by * 100)}% of its length at ${at(run.times[worst])}. Move its two ends closer together`);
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

/** Scenery that goes on and on is nowhere near its start when its state is left, and rushes back there. */
function astray(doc: Doc, layer: Doc["layers"][number], problems: Problem[]) {
  for (const state of layer.states) {
    const motion = doc.motions[state.motion];
    if (!motion?.loop) continue;
    // One that starts over is put back at once, by a key that holds.
    const parts = motion.tracks.filter(({ slot, keys }) => [X, Y, TRAVEL].includes(doc.slots[slot].prop) && keys.some((k, i) => i && k.e?.length === 0 && Math.abs(k.v - keys[i - 1].v) > 1)).map(({ slot }) => doc.slots[slot].part);
    const exits = new Set([...state.on, ...state.when, ...layer.on].map(({ to }) => to).concat(state.then < 0 ? [] : state.then));
    for (const next of [...exits].map((to) => layer.states[to]).filter((s) => s.motion !== state.motion)) {
      const there = next.motion < 0 ? atRest(doc) : new Player(solo(doc, next.motion));
      for (let t = 0; next.motion >= 0 && t < doc.motions[next.motion].duration; t += TICK) there.step();
      const seen = parts.filter((i) => doc.parts.some((_, k) => lineage(doc, k).includes(i) && there.alpha[k] > 0));
      if (seen.length)
        problems.push({ level: "warning", path: ["layers", layer.id, "states", state.id], message: `is left for "${next.id}" with "${doc.parts[seen[0]].id}" somewhere on its way, and it rushes back to the start from there. Give "${next.id}" the motion "${motion.id}" as well, with "speed": 0, and it stops where it is` });
    }
  }
}

const lineage = (doc: Doc, i: number): number[] => (i < 0 ? [] : [i, ...lineage(doc, doc.parts[i].parent)]);

/** A leap that comes from nowhere: the body rises fast, and nothing sank first. */
function windUp(doc: Doc, run: Watched, root: number, hint: Report) {
  const y = run.world.map((w) => w[root * 6 + 5]);
  const size = doc.size[1];
  const across = Math.round(0.25 / FRAME);
  const f = y.findIndex((v, k) => k >= across && y[k - across] - v > size * 0.06);
  if (f < 0) return;
  let off = f;
  while (off > 0 && y[off - 1] > y[off] + size * 1e-4) off--;
  const top = (k: number) => Math.min(...run.outlines[k].filter((o, i) => o.length && lineage(doc, i).includes(root)).map((o) => bounds(o).minY));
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
