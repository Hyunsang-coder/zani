import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Kind } from "../src/art.ts";
import { load } from "../src/file.ts";
import { importSvg } from "../src/import-svg.ts";
import { bounds, contains, flatten } from "../src/path.ts";
import { Player, solo } from "../src/player.ts";
import { rigArt, takeOut } from "../src/rig.ts";
import { bear } from "./helpers.ts";

const fox = readFileSync(new URL("./drawings/fox.svg", import.meta.url), "utf8");

const courier = readFileSync(new URL("../examples/courier/courier.svg", import.meta.url), "utf8");

const mia = readFileSync(new URL("./drawings/mia.svg", import.meta.url), "utf8");

const biscuit = readFileSync(new URL("../examples/biscuit/biscuit.svg", import.meta.url), "utf8");

/** A dog on long legs, the hind ones with a heel. */
const hound = readFileSync(new URL("drawings/hound.svg", import.meta.url), "utf8");

const priya = readFileSync(new URL("../examples/priya/priya.svg", import.meta.url), "utf8");
const cat = readFileSync(new URL("../examples/cat/cat.svg", import.meta.url), "utf8");

/** The same person in trousers with a wide hem. */
const wide = mia.replace("M445.5 1055H485.5V1333H445.5Z", "M445 1000H498V1335L330 1310Z").replace("M554.5 1055H514.5V1333H554.5Z", "M555 1000H502V1335L670 1310Z");

const rig = (svg: string, kind: Kind = "biped", style?: string) => {
  const art = load(importSvg(svg, "art").source);
  const made = rigArt(art.source!, art.doc!, kind, undefined, style);
  return { ...made, art: art.doc!, ...load(made.source, true) };
};

for (const [name, svg] of [["bear", bear], ["fox", fox], ["person", mia], ["person without outlines", priya], ["cat without outlines", cat]]) test(`a named drawing of a ${name} can make every borrowed move at once`, () => {
  const { doc, problems } = rig(svg);
  assert.deepEqual(problems, []);
  assert.deepEqual(["idle", "wave", "cheer", "cry", "nod", "shake", "show", "think"].filter((id) => !doc!.motions.some((m) => m.id === id)), []);
});

for (const [name, svg, kind] of [["bear", bear], ["fox", fox], ["person", mia], ["person without outlines", priya], ["cat without outlines", cat], ["puppy", biscuit, "quadruped"], ["hound", hound, "quadruped"]] as [string, string, Kind?][]) {
  test(`rigging leaves the ${name} looking as it was drawn`, () => {
    const { doc, art, source } = rig(svg, kind);
    const [before, after] = [new Player(art), new Player({ ...doc!, layers: [], drives: [] })];
    const [x, y] = source!.parts[0].offset ?? [0, 0];
    let compared = 0;
    art.parts.forEach((part, i) => {
      const find = (id: string) => doc!.parts.findIndex((p) => p.id === id);
      // A shape that covers its own edge is a little smaller, and the edge is where it was.
      const k = find(`${part.id}:edge`) < 0 ? find(part.id) : find(`${part.id}:edge`);
      if (!part.paths || !doc!.parts[k]?.paths || /^leg/.test(part.id)) return;
      // Shapes that bend are cut into shorter curves, so compare the boxes round them.
      const [a, b] = [bounds(before.outline(i)), bounds(after.outline(k))];
      for (const [was, is] of [[a.minX + x, b.minX], [a.maxX + x, b.maxX], [a.minY + y, b.minY], [a.maxY + y, b.maxY]]) assert.ok(Math.abs(was - is) < 1, `${part.id} moved from ${was} to ${is}`);
      compared++;
    });
    assert.ok(compared > 10);
  });

  // Without outlines there are no edges.
  if (svg !== priya && svg !== cat) test(`no edge of the ${name} disappears under what it goes round`, () => {
    const { doc } = rig(svg, kind);
    const edges = doc!.parts.flatMap(({ id, stroke }, i) => (id.endsWith(":edge") && stroke ? [{ id, edge: i, over: doc!.parts.findIndex((p) => p.id === id.slice(0, -5)) }] : []));
    assert.ok(edges.length);
    for (const [index, motion] of doc!.motions.entries()) {
      const player = new Player(solo(doc!, index));
      for (let t = 0; t < motion.duration * 120; t++) {
        player.step();
        if (t % 10) continue;
        for (const { id, edge, over } of edges) {
          const outline = player.outline(edge);
          const round = outline.map((pts) => flatten(pts));
          for (const pts of player.outline(over)) for (let k = 0; k < pts.length; k += 6)
            assert.ok(contains(outline, pts[k], pts[k + 1]) || round.some((c) => c.some((x, n) => n % 2 === 0 && Math.hypot(x - pts[k], c[n + 1] - pts[k + 1]) < 12)), `${id} is crossed at ${t} of ${motion.id}`);
        }
      }
    }
  });
}

for (const [name, svg] of [["short", biscuit], ["long", hound]]) test(`an animal on ${name} legs walks, runs and sits without slipping or sinking`, () => {
  const { doc, problems } = rig(svg, "quadruped");
  assert.deepEqual(problems.map((p) => /^(walks in its place|sets off|comes to a stand)/.exec(p.message)?.[1]).filter((m, k, all) => m !== all[k - 1]), ["walks in its place", "sets off", "comes to a stand"]);
  const low = (player: Player, ids: RegExp) => Math.max(...doc!.parts.flatMap((p, i) => (p.paths && ids.test(p.id) ? [bounds(player.outline(i)).maxY] : [])));
  const [paws, rump] = [/^(fore|hind)(Near|Far)Paw/, /^torso|^hind.*Leg/];
  const still = new Player({ ...doc!, layers: [], drives: [] });
  const [ground, tall] = [low(still, paws), low(still, paws) - low(still, /^nose/)];
  for (const id of ["start", "walk", "dash", "run", "stopNear", "stopFar", "brake", "sit"]) {
    const index = doc!.motions.findIndex((m) => m.id === id);
    const player = new Player(solo(doc!, index));
    for (let t = 1; t < doc!.motions[index].duration * 120; t++) {
      player.step();
      assert.ok(Math.max(low(player, paws), low(player, rump)) < ground + tall * 0.02, `${id} sinks into the ground at ${t}`);
    }
    if (id === "sit") assert.ok(low(player, rump) > ground - tall * 0.03, "it sits on the ground");
  }
});

test("an animal on short legs trots, with the legs across from each other going together", () => {
  const { source, doc } = rig(biscuit, "quadruped");
  const player = new Player(solo(doc!, doc!.motions.findIndex((m) => m.id === "walk")));
  const [hindNear, foreFar, hindFar, foreNear] = ["hindNearPaw", "foreFarPaw", "hindFarPaw", "foreNearPaw"].map((id) => doc!.parts.findIndex((p) => p.id === `${id}-1`));
  const still = new Player({ ...doc!, layers: [], drives: [] });
  const moved = (part: number) => bounds(player.outline(part)).minX - bounds(still.outline(part)).minX;
  for (let t = 0; t < 67; t++) {
    player.step();
    for (const [a, b] of [[hindNear, foreFar], [hindFar, foreNear]]) assert.ok(Math.abs(moved(a) - moved(b)) < 6, `they part at ${t}`);
  }
  assert.ok(source!.motions!.walk);
  assert.equal(rig(hound, "quadruped").source!.motions!.walk, undefined);
  const walker = rig(courier, "side").source!;
  const { problems } = load(JSON.stringify({ ...walker, motions: { ...walker.motions, walk: { loop: true, beats: [{ do: "trot" }] } } }));
  assert.match(problems[0].message, /"trot" takes four feet/);
});

test("how a leg is drawn decides which joints it gets", () => {
  const straight = hound.replace(/M197\.5 583\.5C201[^"]*/, "M190 560C190 520 250 520 250 560L235 819H180Z").replace(/M197\.5 583\.5C200[^"]*/, "M190 560L180 819M250 560L235 819");
  const limbs = (svg: string) => {
    const { source } = rig(svg, "quadruped");
    return ["hindNear", "foreFar"].map((leg) => source!.parts.find((p) => p.id === `${leg}Bones`)!.limb!).map(({ to, bend }) => [to, bend]);
  };
  assert.deepEqual(limbs(hound), [["hindNearHock", 1], ["foreFarPaw", 1]]);
  assert.deepEqual(limbs(straight), [["hindNearPaw", 1], ["foreFarPaw", 1]]);
  assert.deepEqual(limbs(biscuit), [["hindNearPaw", 0], ["foreFarPaw", 0]]);
});

test("what the names say decides how each piece moves", () => {
  const { source } = rig(fox);
  const part = (id: string) => source!.parts.find((p) => p.id === id)!;
  assert.equal(part("tail").hose!.joints, 8);
  assert.deepEqual(part("tail-1").bones, ["tail"]);
  assert.equal(part("handL").parent, "armL");
  assert.equal(part("legL").limb!.to, "footL");
  assert.equal(part("lids").parent, "calm");
  assert.deepEqual(source!.rig!.eyes, ["calm-1", "calm-2"]);
  assert.deepEqual(source!.looks!.face.scared, ["shocked"]);
});

test("eyes are out of sight while the lids are shut, and an open hand takes the place of a closed one", () => {
  const { doc, source } = rig(mia);
  assert.deepEqual({ ...source!.looks!.lids }, { open: source!.rig!.eyes, shut: ["lids"] });
  assert.deepEqual({ ...source!.looks!["hand*"] }, { rest: ["fist*"], open: ["palm*"] });
  const [wave, palm] = [doc!.motions.findIndex((m) => m.id === "wave"), doc!.parts.findIndex((p) => p.id === "palmL")];
  const shown = (player: Player) => (player.step(), player.alpha[palm]);
  assert.deepEqual([shown(new Player(doc!)), shown(new Player(solo(doc!, wave)))], [0, 1]);
});

test("lashes go with the eye they touch when it shuts, and brows stay", () => {
  const { source } = rig(mia.replace(`<g id="lids" display`, `<path id="lashL" d="M443 676L449 678" fill="none" stroke-width="3"/><path id="browL" d="M440 655Q454 648 466 655" fill="none"/>\n$&`));
  const open = source!.looks!.lids.open as string[];
  assert.deepEqual(["lashL", "browL"].map((id) => open.includes(id)), [true, false]);
});

test("two legs get the same joints, also if only one is drawn evenly", () => {
  const { source } = rig(fox.replace("M390 1240 A42 42 0 0 1 474 1240 L474 1385", "M350 1240 A62 62 0 0 1 474 1240 L474 1385"));
  assert.deepEqual(["thighL", "thighR"].map((id) => source!.parts.some((p) => p.id === id)), [true, true]);
});

test("a natural character keeps its arms their length and its elbows, and a bouncy one doesn't", () => {
  const drawing = load(importSvg(mia, "mia").source, false);
  const moved = (style: string) => {
    const doc = load(rigArt(drawing.source!, drawing.doc!, "biped", undefined, style).source).doc!;
    const joints = ["armL:1", "armL:2", "armL:3", "armL:4", "armL:end"].map((id) => doc.parts.findIndex((p) => p.id === id));
    const player = new Player(solo(doc, doc.motions.findIndex((m) => m.id === "cheer")));
    const at = (part: number) => [player.world[part * 6 + 4], player.world[part * 6 + 5]];
    const head = doc.parts.findIndex((p) => p.id === "head");
    const chest = doc.parts.findIndex((p) => p.id === "chest");
    const spans = Array.from({ length: 200 }, () => {
      player.step();
      const points = joints.map(at);
      const long = points.slice(1).reduce((sum, [x, y], k) => sum + Math.hypot(x - points[k][0], y - points[k][1]), 0);
      return [long, Math.hypot(at(head)[0] - at(chest)[0], at(head)[1] - at(chest)[1])];
    });
    return [0, 1].map((k) => Math.max(...spans.map((s) => s[k])) / spans[0][k]);
  };
  const [natural, bouncy] = [moved("natural"), moved("bouncy")];
  assert.ok(natural[0] < 1.08, `the arm is ${natural[0]} times as long`);
  assert.ok(bouncy[0] > 1.15, `the arm is ${bouncy[0]} times as long`);
  assert.ok(natural[1] < 1.1, `the head is ${natural[1]} times as far from the waist`);
});

test("glasses belong to the face and keep their shape", () => {
  const { source } = rig(mia.replace(`<g id="fringe">`, `<g id="glasses"><circle cx="455" cy="680" r="30" fill="none"/><circle cx="545" cy="680" r="30" fill="none"/></g>\n<g id="fringe">`));
  const { parent, stiff } = source!.parts.find((p) => p.id === "glasses")!;
  assert.deepEqual([parent, stiff], ["face", true]);
});

test("the ear of an animal turns where it joins the head, hanging or standing, and its neck bends", () => {
  const [ear] = /<g id="ear">[^]*?<\/g>/.exec(hound)!;
  const standing = `<path id="ear" d="M590 330L640 150L690 310Z" fill="#cb741d"/>`;
  for (const [svg, up] of [[hound, false], [hound.replace(ear, standing), true]] as const) {
    const { pivot, tip, jiggle } = rig(svg, "quadruped").source!.parts.find((p) => p.id === "ear")!;
    assert.equal(tip![1] < pivot![1], up);
    assert.ok(up ? pivot![1] > 280 && (jiggle as { limit: number }).limit < 10 : pivot![1] < 340);
  }
  const { source } = rig(hound.replace(`<g id="head">`, `<path id="neck" d="M560 420L700 440L680 540L540 520Z" fill="#cb741d"/>\n<g id="head">`), "quadruped");
  assert.deepEqual(source!.parts.find((p) => p.id === "neck")!.bones, ["chest", "head"]);
});

test("rigging says what it didn't find", () => {
  assert.deepEqual(rig(hound, "quadruped").notes.filter((n) => n.includes("heel")), []);
  const straight = hound.replace(/M197\.5 583\.5C201[^"]*/, "M190 560C190 520 250 520 250 560L235 819H180Z").replace(/M197\.5 583\.5C200[^"]*/, "M190 560L180 819M250 560L235 819");
  assert.match(rig(straight, "quadruped").notes.join("\n"), /"hindNearLeg" has a knee but no heel/);
  assert.match(rig(mia).notes.join("\n"), /^The canvas is now \d+ by \d+/m);
});

test("long hair hangs behind the body, wherever it was drawn, and goes with the head", () => {
  const [, hair] = /(<g id="hairBack">[^]*?<\/g>\n)/.exec(mia)!;
  const inHead = mia.replace(hair, "").replace(`<g id="head">\n`, (open) => open + hair);
  for (const [svg, said] of [[mia, 0], [inHead, 1]] as const) {
    const { source, notes } = rig(svg);
    const at = (id: string) => source!.parts.findIndex((p) => p.id === id);
    assert.ok(at("shadow") < at("hairBack-3") && at("hairBack-3") < at("legL-1"));
    assert.deepEqual([source!.parts[at("hairBack")].parent, source!.parts[at("hairBack")].depth], ["head", -0.2]);
    assert.equal(notes.filter((n) => n.includes(`"hairBack" hangs down behind the body`)).length, said);
  }
});

test("an arm over the body turns round its shoulder, and one behind it bends out from under it", () => {
  const bones = (svg: string) => {
    const { source, doc } = load(importSvg(svg, "art").source);
    return load(rigArt(source!, doc!, "biped").source, false).source!.parts.find((p) => p.id === "armL-1")!.bones;
  };
  assert.deepEqual(bones(mia), ["armL", "armL:end"]);
  assert.deepEqual({ ...(bones(fox) as object) }, { chest: 0.5, armL: 1, "armL:end": 1 });
});

test("the outline of a sleeve stays on the body beside the neck and in the armpit, however far the arm goes up", () => {
  const { source, doc } = rig(mia, "biped", "natural");
  assert.deepEqual(source!.parts.filter((p) => /^arm[LR]$/.test(p.id)).map((p) => p.hose!.shoulder), [[[452, 801], [433, 882]], [[548, 801], [567, 882]]]);
  const starting = (at: string) => doc!.parts.findIndex((p) => p.id === source!.parts.find((q) => q.stroke && !q.fill && String(q.shape).startsWith(at))!.id);
  const [sleeve, collar, side] = [doc!.parts.findIndex((p) => p.id === "armL-2"), starting("M452 801L"), starting("M433 882")];
  for (const id of ["wave", "cheer", "surprise"]) {
    const index = doc!.motions.findIndex((m) => m.id === id);
    const player = new Player(solo(doc!, index));
    for (let t = 0; t < doc!.motions[index].duration * 120; t++) {
      player.step();
      const [arm, neck, under] = [sleeve, collar, side].map((i) => player.outline(i)[0]);
      const gap = Math.max(Math.hypot(arm[0] - neck[0], arm[1] - neck[1]), Math.hypot(arm.at(-2)! - under[0], arm.at(-1)! - under[1]));
      assert.ok(gap < 4, `the sleeve is ${gap} away from the body at ${t} of ${id}`);
    }
  }
});

test("a neck stays with the chest, and the head turns in the middle of it", () => {
  for (const svg of [mia, mia.replace(/(<path id="neck"[^>]*>\n)([^]*<g id="head">\n)/, "$2$1")]) {
    const { source, notes } = rig(svg);
    const [neck, head] = ["neck", "head"].map((id) => source!.parts.find((p) => p.id === id)!);
    assert.equal(neck.parent, "chest");
    assert.ok(head.pivot![1] > 767 && head.pivot![1] < 798, "between the chin and the collar");
    assert.deepEqual(notes.filter((n) => n.includes("neck")), []);
  }
});

test("a leg in a skirt has no knee to stick out beside it", () => {
  const { source } = rig(mia.replaceAll(/(<g id="leg[LR]">\n<path d=")[^"]*/g, (_, start) => `${start}${start.includes("legL") ? "M446 1075C446 1050 486 1050 486 1075V1320C486 1342 446 1342 446 1320Z" : "M514 1075C514 1050 554 1050 554 1075V1320C554 1342 514 1342 514 1320Z"}`));
  const part = (id: string) => source!.parts.find((p) => p.id === id)!;
  assert.equal(part("thighL").limb!.bend, 0);
  assert.deepEqual({ ...(part("legL-1").bones as object) }, { "thighL:upper": 1, "thighL:lower": 1, footL: 0.8 });
});

test("from the side, both legs bend forwards and the feet keep up with the ground", () => {
  const { doc, source, problems } = rig(courier, "side");
  assert.deepEqual(problems.filter((p) => p.level !== "hint"), []);
  const part = (id: string) => source!.parts.find((p) => p.id === id)!;
  assert.deepEqual(["farLeg", "nearLeg"].map((id) => part(id).limb!.bend), [1, 1]);
  assert.deepEqual(part("nearLeg").limb!.from, [446, 706], "a leg drawn as a line starts where the line does");
  assert.deepEqual(part("nearFoot").pivot, [446, 890]);
  assert.equal(part("farHand").parent, "farArm");
  assert.deepEqual(problems.map((p) => /(?:every|in|for) ([\d.]+)s/.exec(p.message)?.[1]), ["0.96", "0.6", "0.47", "0.43", "0.48", "0.60"], "walking, running, setting off and stopping say how fast the ground goes");
  const standing = new Player({ ...doc!, layers: [], drives: [] });
  const walking = new Player(solo(doc!, doc!.motions.findIndex((m) => m.id === "walk")));
  const foot = doc!.parts.findIndex((p) => p.id === "nearFoot");
  let [least, most] = [Infinity, -Infinity];
  for (let t = 0; t < 115; t++) {
    walking.step();
    const by = walking.world[foot * 6 + 4] - standing.world[foot * 6 + 4];
    [least, most] = [Math.min(least, by), Math.max(most, by)];
  }
  assert.ok(least < -60 && most > 60, `the foot goes from ${least} to ${most}`);
});

for (const [name, svg, kind] of [["person", courier, "side"], ["puppy", biscuit, "quadruped"], ["hound", hound, "quadruped"]] as const) test(`a ${name} sets off and takes a last step without slipping, on a ground that goes along with it`, () => {
  const { source, problems } = rig(svg, kind);
  const said = (motion: RegExp, what: RegExp) => what.exec(problems.find((p) => motion.test(p.path.join(".")) && what.test(p.message))!.message)!.slice(1).map(Number);
  for (const [gait, input, start, stop] of [["walk", "walking", "start", /stopNear/], ["run", "running", "dash", /brake/]] as const) {
    const [distance, every] = said(new RegExp(`${gait}$`), /by (\d+) units every ([\d.]+)s/);
    const [, slowing] = said(stop, /another (\d+) units .* for ([\d.]+)s/);
    const [, starting] = said(new RegExp(start), /by (\d+) units .* in ([\d.]+)s/);
    const during = (state: string, to: string) => ({ input: `body.${state}`, is: true, to });
    const stops = (gait === "walk" ? ["stopNear", "stopFar"] : kind === "side" ? ["brakeNear", "brakeFar"] : ["brake"]).map((state) => during(state, "stopping"));
    const { doc } = load(JSON.stringify({
      ...source, motions: { ...source!.motions, street: { loop: true, beats: [{ do: "drift", part: "street", angle: 180, distance, for: every }] } },
      parts: [{ id: "street", pivot: [0, 0] }, ...source!.parts],
      layers: { ...source!.layers, street: { start: "still", when: [during("idle", "still"), during(start, "going"), during(gait, "going"), ...stops], states: {
        still: { motion: "street", speed: 0, fade: 0.05 }, going: { motion: "street", fade: starting }, stopping: { motion: "street", speed: 0, fade: slowing },
      } } },
    }));
    const feet = doc!.parts.flatMap((p, i) => (/^(near|far)Foot$|^(fore|hind)(Near|Far)Paw$/.test(p.id) ? [i] : []));
    const under = (i: number, foot: number): boolean => i >= 0 && (i === foot || under(doc!.parts[i].parent, foot));
    const sole = (player: Player, foot: number) => doc!.parts.flatMap((p, i) => (p.paths && under(i, foot) ? player.outline(i).flatMap((c) => { const pts = flatten(c); return Array.from({ length: pts.length / 2 }, (_, k) => [pts[k * 2], pts[k * 2 + 1]]); }) : []));
    const ground = feet.map((foot) => Math.max(...sole(new Player({ ...doc!, layers: [], drives: [] }), foot).map(([, y]) => y)));
    const body = doc!.layers.findIndex((l) => l.id === "body");
    /** How far each foot slips over the street while it is on it. */
    const slipping = (player: Player, on: () => boolean) => {
      const slips = feet.map(() => 0);
      let before = { street: player.world[4], soles: feet.map((foot) => sole(player, foot)) };
      while (on()) {
        player.step();
        const now = { street: player.world[4], soles: feet.map((foot) => sole(player, foot)) };
        const by = now.street - before.street;
        if (Math.abs(by) < distance / 2) now.soles.forEach((points, n) => {
          const low = points.reduce((best, [, y], k) => (y > points[best][1] ? k : best), 0);
          if (points[low][1] > ground[n] - 1 && before.soles[n][low][1] > ground[n] - 1) slips[n] += Math.abs(points[low][0] - before.soles[n][low][0] - by);
        });
        before = now;
      }
      return slips;
    };
    for (const wait of [200, 217, 239]) {
      const player = new Player(doc!);
      const heard: string[] = [];
      player.onEvent = (event) => heard.push(event);
      for (let t = 0; t < 30; t++) player.step();
      player.set(input, 1);
      player.step();
      assert.equal(player.states[body], start);
      const first = slipping(player, () => player.states[body] === start);
      assert.equal(player.states[body], gait);
      assert.ok(Math.max(...first) < doc!.size[1] * 0.025, `${gait}: the feet slip by ${first.map(Math.round)} when it sets off`);
      for (let t = 0; t < wait; t++) player.step();
      player.set(input, 0);
      let waited = 0;
      for (; player.states[body] === gait; waited++) player.step();
      assert.ok(waited <= 64, `it stops within half a second (${waited} steps)`);
      const slips = slipping(player, () => player.states[body] !== "idle");
      assert.deepEqual(heard, ["start", "stop"]);
      assert.ok(Math.max(...slips) < doc!.size[1] * 0.025, `${gait}: the feet slip by ${slips.map(Math.round)}`);
      const rest = new Player({ ...doc!, layers: [], drives: [] });
      feet.forEach((foot) => assert.ok(Math.abs(player.world[foot * 6 + 4] - rest.world[foot * 6 + 4]) < 1, "every foot is back where it was drawn"));
    }
    const player = new Player(doc!, { [input]: 1 });
    for (let t = 0; t < 200; t++) player.step();
    player.set(input, 0);
    player.fire("halt");
    player.step();
    assert.equal(player.states[body], "idle", "there is a way to stop at once");
  }
});

test("a piece without a usual name moves with what it covers, and that is said", () => {
  const { notes, source } = rig(bear.replace("</g></svg>", `<circle id="medal" cx="200" cy="300" r="12"/></g></svg>`));
  assert.ok(notes.some((n) => n.includes(`"medal" has no usual name. It moves with torso`)));
  const part = (id: string) => source!.parts.find((p) => p.id === id)!;
  assert.deepEqual({ ...(part("medal").bones as object) }, { hips: 1, chest: 1, "thighL:upper": 0.3, "thighR:upper": 0.3 });
});

test("what it carries keeps its shape, and hangs on the chest in one piece", () => {
  const { source } = rig(bear.replace(/(<svg[^>]*>\s*<g[^>]*>)/, `$1<g id="pack"><rect id="flap" x="50" y="362" width="98" height="40"/><rect id="pocket" x="60" y="370" width="30" height="20"/></g>`));
  const part = (id: string) => source!.parts.find((p) => p.id === id)!;
  assert.deepEqual([part("pack").parent, part("flap").parent, part("flap").bones], ["chest", "pack", undefined]);
  assert.equal(part("pack").jiggle, undefined, "a pack on the back is held still");
});

test("long hair swings after the head", () => {
  const { pivot, tip, jiggle } = rig(mia).source!.parts.find((p) => p.id === "hairBack")!;
  assert.ok(jiggle && tip![1] > pivot![1]);
});

test("a bag at the hip hangs on the body, though more of it lies over the leg behind", () => {
  const { source } = rig(wide.replace('<g id="head">', '<g id="bag"><path d="M540 1000H640V1150H540Z" fill="#fff"/><path d="M540 1040H640" stroke="#000"/></g><g id="head">'));
  const { parent, pivot, tip, jiggle } = source!.parts.find((p) => p.id === "bag")!;
  assert.equal(parent, "chest");
  assert.ok(jiggle && pivot![1] < tip![1]);
});

test("in trousers with a wide hem the ankle stays over the foot", () => {
  const [left, right] = ["footL", "footR"].map((id) => rig(wide).source!.parts.find((p) => p.id === id)!.pivot![0]);
  assert.ok(left > 413 && left < 489 && right > 511 && right < 587, `${left} ${right}`);
});

test("a character in a scene is rigged where it stands, and the scene stays as it is", () => {
  const [, open, inner] = /^([^]*?<svg[^>]*>)([^]*)<\/svg>\s*$/.exec(courier)!;
  const svg = `${open}<rect id="sky" width="900" height="900"/><g id="houses"><rect id="wall" y="500" width="300" height="400"/></g><g id="child">${inner}</g><rect id="fence" y="850" width="900" height="50"/></svg>`;
  const art = load(importSvg(svg, "art").source);
  const { character, scene } = takeOut(art.source!, "child");
  const made = load(rigArt(character, load(JSON.stringify(character)).doc!, "side", scene).source, true);
  assert.deepEqual(made.problems.filter((p) => p.level !== "hint"), []);
  assert.deepEqual(made.source!.size, art.source!.size);
  const ids = made.source!.parts.map((p) => p.id);
  assert.deepEqual([ids.slice(0, 4), ids.at(-1), ids.includes("child")], [["sky", "houses", "wall", "root"], "fence", false]);
  assert.throws(() => takeOut(art.source!, "kid"), /no group called "kid"\. It has houses, child/);
});

test("a drawing that can't be rigged says why", () => {
  assert.throws(() => rig(bear.replace(`id="torso"`, `id="blob"`)), /no part called torso/);
  assert.throws(() => rig(biscuit.replaceAll("hindFar", "backFar"), "quadruped"), /no part called hindFarLeg or hindFarPaw/);
  assert.throws(() => rig(biscuit.replace(/(<svg[^>]*>)([^]*)<\/svg>/, `$1<g transform="matrix(-1 0 0 1 1000 0)">$2</g></svg>`), "quadruped"), /faces left/);
  const { doc, source } = rig(bear);
  assert.throws(() => rigArt(source!, doc!, "biped"), /rigged already/);
  const art = load(importSvg(bear, "art").source);
  assert.throws(() => rigArt({ ...art.source!, motions: { hop: { beats: [{ do: "jump" }] } } }, art.doc!, "biped"), /already has motions/);
});

test("hands meet on the chest only if the arms are drawn over the body", () => {
  const apart = (svg: string) => {
    const doc = rig(svg, "biped", "natural").doc!;
    const player = new Player(solo(doc, doc.motions.findIndex((m) => m.id === "cheer")));
    const [left, right] = ["handL", "handR"].map((id) => doc.parts.findIndex((p) => p.id === id) * 6 + 4);
    const gaps = Array.from({ length: 80 }, () => (player.step(), player.world[right] - player.world[left]));
    return Math.min(...gaps) / gaps[0];
  };
  assert.ok(apart(mia) < 0.4, `the hands of the person stay ${apart(mia)} of the way apart`);
  assert.ok(apart(fox) > 0.8, `the hands of the fox come to ${apart(fox)} of the way`);
});

/** An animal that sits facing you, in plain shapes. */
const sitter = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 640">
<g id="tail"><path d="M250 520C320 520 330 440 320 400" fill="none" stroke="#c84" stroke-width="30" stroke-linecap="round"/></g>
<g id="torso"><path d="M140 330H260L290 560H110Z" fill="#c84"/></g>
<g id="footL"><ellipse cx="130" cy="560" rx="30" ry="16" fill="#fff"/></g>
<g id="footR"><ellipse cx="270" cy="560" rx="30" ry="16" fill="#fff"/></g>
<g id="armL"><path d="M155 350H185V550H155Z" fill="#da6"/><g id="handL"><ellipse cx="170" cy="556" rx="22" ry="14" fill="#fff"/></g></g>
<g id="armR"><path d="M215 350H245V550H215Z" fill="#da6"/><g id="handR"><ellipse cx="230" cy="556" rx="22" ry="14" fill="#fff"/></g></g>
<g id="head"><ellipse id="skull" cx="200" cy="230" rx="120" ry="100" fill="#fb6"/>
<g id="earL"><path d="M100 180L110 90L170 140Z" fill="#fb6"/></g><g id="earR"><path d="M300 180L290 90L230 140Z" fill="#fb6"/></g>
<g id="calm"><circle cx="160" cy="230" r="12"/><circle cx="240" cy="230" r="12"/><path d="M190 270H210V274H190Z"/></g>
<g id="yawning" display="none"><path id="shutL" d="M145 230H175V234H145Z"/><path id="shutR" d="M225 230H255V234H225Z"/><g id="yawn"><ellipse cx="200" cy="280" rx="16" ry="22" fill="#a33"/></g></g>
</g></svg>`;

test("an animal that sits bends its front legs without an elbow, and shows its paws in front of its head", () => {
  const hand = '<ellipse cx="170" cy="556" rx="22" ry="14" fill="#fff"/>';
  const { source } = rig(sitter.replace(hand, `<g id="fistL">${hand}</g><g id="palmL" display="none">${hand}</g>`), "pet", "natural");
  const at = (id: string) => source!.parts.findIndex((p) => p.id === id);
  assert.equal((source!.parts[at("armL")].hose as { soft?: number }).soft, 1);
  assert.ok(at("armL") < at("head") && at("fistL") > at("head") && at("palmL") > at("head"));
});

test("a front leg folds up before it turns, and never sweeps round at its full length", () => {
  const { doc } = rig(sitter, "pet", "natural");
  const hand = doc!.parts.findIndex((p) => p.id === "handL");
  for (const motion of ["groom", "ponder", "gotIt"]) {
    const player = new Player(solo(doc!, doc!.motions.findIndex((m) => m.id === motion)));
    const root = 170, side = Array.from({ length: 200 }, () => {
      player.step();
      return [player.world[hand * 6 + 4], player.world[hand * 6 + 5]];
    });
    const level = side.filter(([, y]) => Math.abs(y - side[0][1]) > 60).map(([x]) => Math.abs(x - root));
    assert.ok(Math.max(...level) < 150, `${motion}: the paw is ${Math.max(...level)} to the side`);
  }
});

test("an animal that sits washes with its leg in front of its head, and lies down with its legs behind it", () => {
  const { source, doc } = rig(sitter, "pet", "natural");
  const order = (id: string) => source!.parts.findIndex((p) => p.id === id);
  assert.ok(order("armL-1") < order("head") && order("overL-1") > order("skull") && order("overL-1") < order("handL"));
  const shown = (motion: string, time: number) => {
    const player = new Player(solo(doc!, doc!.motions.findIndex((m) => m.id === motion)));
    for (let t = 0; t < time; t += 1 / 60) player.advance(1 / 60);
    return ["armL-1", "overL-1"].map((id) => player.alpha[doc!.parts.findIndex((p) => p.id === id)]);
  };
  assert.deepEqual(shown("groom", 1.5), [0, 1]);
  assert.deepEqual(shown("groom", 3.1), [1, 0]);
  assert.deepEqual(shown("loaf", 1), [1, 0]);
});

test("an animal that sits keeps the size of its head when it lies down, and of its eyes when it yawns", () => {
  const { source, doc } = rig(sitter, "pet", "natural");
  assert.deepEqual(source!.looks!.face.yawn, ["yawning"]);
  const range = (motion: string, id: string) => {
    const player = new Player(solo(doc!, doc!.motions.findIndex((m) => m.id === motion)));
    const part = doc!.parts.findIndex((p) => p.id === id);
    const tall = Array.from({ length: 240 }, () => {
      player.step();
      return Math.hypot(player.world[part * 6 + 2], player.world[part * 6 + 3]);
    });
    return Math.max(...tall) / Math.min(...tall);
  };
  assert.ok(range("loaf", "head") < 1.1, `the head changes ${range("loaf", "head")} times`);
  assert.ok(range("stretch", "yawning") < 1.12, `the eyes change ${range("stretch", "yawning")} times`);
  assert.ok(range("stretch", "yawn") > 1.5, "the mouth doesn't open");
});
