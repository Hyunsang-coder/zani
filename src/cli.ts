#!/usr/bin/env node
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import type { Event } from "./checks.ts";
import { builtIn, fitted, inline, library, load, readNotes, writeMotion, writeNotes } from "./file.ts";
import type { Loaded } from "./file.ts";
import { lottie } from "./lottie.ts";
import { spritesheet } from "./spritesheet.ts";
import { film } from "./film.ts";
import type { FilmOptions } from "./film.ts";
import { beside, isPicture, measured } from "./picture.ts";
import { checkArt } from "./art.ts";
import { importSvg } from "./import-svg.ts";
import { redraw } from "./redraw.ts";
import { rigArt, takeOut } from "./rig.ts";
import { solo } from "./player.ts";
import { serve } from "./preview/server.ts";
import { isVideo, video } from "./video.ts";
import { VERBS } from "./verbs.ts";

const HELP = `zani: character animation that agents can write, see and fix

  zani art <file> [--for biped|pet|side|quadruped|scene]
                                                See what in a drawing will get in the way of moving it
  zani import <art.svg> [-o file.motion.json]   Turn an SVG into parts, and say the same
      --into file.motion.json   Put a new version of the drawing into a file that is rigged already, and keep the rig and the motions
  zani rig <file> --for biped|pet|side|quadruped
                                                Give a drawing whose pieces are named its joints, so that it can move at once
      --part child           The group that is the character, if there is a scene around it. For zani art as well
      --style bouncy         For biped and pet. Default: natural, whose arms keep their length. bouncy is for what has no bones
  zani check <file> [--json]                    Validate, then play every motion looking for mistakes
  zani export <file> --motion <name> [-o sheet.png]   Write a transparent sprite sheet and sheet.atlas.json
      --format spritesheet --transparent   The default output
      --fps <n>              Frames per second (1–120). Default 30
      --columns <n>          Frames per row. Default: a roughly square grid
      --width <px>           Width of one frame. Default 256
  zani export <file> --format lottie --motion <name> [-o name.json]   Write a Lottie file, for Android, Flutter, React Native and the like
      --play, --inputs, --from, --to, --reduced   As for zani film. Without --motion, the live state machine
  zani film <file> [options] [-o film.png]      Draw frames of the motion into one image, or show what an SVG looks like
      --motion <name>        Play one motion alone. Default: the live state machine
      --play "0.3:poke,1:lookX=0.8"   Fire triggers and set inputs at given times. "0.3:@60/40" taps that point
      --inputs "stars=3,title=Well done, Mia"   What the app opens it with: nothing plays to get there
      --from, --to <seconds>    Default: the whole motion, or 2 seconds
      --frames <n>           Default 12
      --trail <part,part>    Dot the path of these parts. Spacing shows speed
      --width <px>           Width of one frame. Default 240
      --crop "x,y,w,h"       Show only this piece of the canvas, larger
      --back <#rrggbb>       What to draw it on, such as the color of a dark screen. Default: white
      --reduced              Show what people who ask for reduced motion get
      --rest                 Show the drawing at rest, without any motion
      --beside picture.png   Show the drawing at rest next to the picture it was drawn after, both as tall as --width says
  zani film <file> -o film.mp4 [--fps 30]       The same options, played into a video instead. Needs ffmpeg. A .mov is see-through
  zani film <picture.png> [--crop "x,y,w,h"] [--width <px>]   Lay a grid with the picture's own coordinates over it, to measure by
  zani preview <file> [--port 4810]             Open a page to play, tweak and comment
  zani notes <file> [--done <id>]               Read people's comments, or mark one as dealt with
  zani build <file> [-o file.json]              Compile for the web and Swift players
  zani verbs                                    List the motion verbs
  zani moves [name] [motion]                    List the moves a character can borrow, what one set brings, or one motion in full.
                                               So can a layer, with its states and fades, or "drives"
      --fit fox.motion.json  Write that motion in this character's own sizes, to copy into its file and change`;

// Bad flags and unreadable files are the caller's to fix, so say what's wrong without a stack trace.
process.on("uncaughtException", (error: NodeJS.ErrnoException) => {
  if (!error.code) throw error;
  fail(error.code === "EEXIST" ? `${error.path} already exists. Pick another name with -o, or put a new version of its drawing into it with zani import <art.svg> --into ${error.path}` : error.message);
});

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", short: "o" }, json: { type: "boolean" }, motion: { type: "string" }, play: { type: "string" }, inputs: { type: "string" }, back: { type: "string" }, crop: { type: "string" }, into: { type: "string" },
    fps: { type: "string" }, columns: { type: "string" }, format: { type: "string" }, transparent: { type: "boolean" },
    from: { type: "string" }, to: { type: "string" }, frames: { type: "string" }, trail: { type: "string" },
    width: { type: "string" }, port: { type: "string" }, done: { type: "string" }, for: { type: "string" }, part: { type: "string" }, reduced: { type: "boolean" }, rest: { type: "boolean" }, fit: { type: "string" }, beside: { type: "string" }, style: { type: "string" }, help: { type: "boolean", short: "h" },
  },
});
const [command, file, detail] = positionals;
if (command === "film") values.motion ??= detail;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function print({ problems }: Loaded, name = file) {
  for (const p of problems) {
    const where = p.path.map((k, i) => (typeof k === "number" ? `[${k}]` : i ? `.${k}` : k)).join("");
    console.log(`${basename(name)}:${p.line} ${p.level}${where ? ` ${where}` : ""}: ${p.message}`);
  }
}

function open(motion = false) {
  const text = readFileSync(file, "utf8");
  if (/<svg[\s>]/.test(text) && command !== "film") fail(`${file} is a drawing. \`zani import ${file}\` turns it into a file that can move`);
  const loaded = load(/<svg[\s>]/.test(text) ? importSvg(text, basename(file, ".svg")).source : text, motion, file);
  if (!loaded.doc) {
    print(loaded);
    process.exit(1);
  }
  return { ...loaded, doc: loaded.doc };
}

const number = (name: "from" | "to" | "frames" | "width" | "port", fallback: number) => {
  const value = values[name] === undefined ? fallback : Number(values[name]);
  return Number.isFinite(value) && value >= 0 ? value : fail(`--${name} must be a number`);
};

if (values.help || !command) {
  console.log(HELP);
} else if (command === "verbs") {
  for (const [name, verb] of Object.entries(VERBS)) {
    const options = Object.entries({ for: verb.for, ...verb.options }).map(([k, v]) => `${k}=${v}`).join(" ");
    console.log(`${name.padEnd(11)} ${options}\n            ${verb.help}`);
  }
} else if (command === "moves") {
  for (const name of file ? [file] : builtIn()) {
    const { motions = {}, inputs = {}, layers = {}, drives = [], taps = {} } = library(name);
    if (detail) {
      const layer = layers[detail];
      if (detail === "drives") console.log(`"drives": [\n${drives.map((d) => `  ${inline(d)}`).join(",\n")}\n]`);
      else if (!motions[detail] && !layer) fail(`"${name}" has no motion or layer called "${detail}". Its motions: ${Object.keys(motions).join(", ")}. Its layers: ${Object.keys(layers).join(", ")}. "drives" shows what its inputs move`);
      if (layer) {
        const { states = {}, ...rest } = layer;
        console.log(`// The layer:\n"${detail}": {\n${Object.entries(rest).map(([key, v]) => `  "${key}": ${inline(v)},\n`).join("")}  "states": {\n${Object.entries(states).map(([id, state]) => `    "${id}": ${inline(state)}`).join(",\n")}\n  }\n}`);
      }
      if (!motions[detail]) continue;
      let motion = motions[detail];
      if (values.fit) {
        const own = load(readFileSync(values.fit, "utf8"), false, values.fit);
        if (!own.doc) fail(`${values.fit} has errors: ${own.problems[0].message}`);
        try {
          motion = fitted(own, detail);
        } catch (error) {
          fail((error as Error).message);
        }
      } else console.log(`// As it was made. --fit <your file> writes it in your character's own sizes.`);
      console.log(`"${detail}": ${writeMotion(motion)}`);
      continue;
    }
    console.log(`"use": ["${name}"]\n  motions  ${Object.entries(motions).map(([id, m]) => `${id}${m.loop ? " (loop)" : ""}`).join(", ")}\n  inputs   ${Object.entries(inputs).map(([id, v]) => `${id} (${v === "trigger" ? v : typeof v === "string" ? "text" : typeof v})`).join(", ")}`);
    const used = new Set(Object.values(motions).flatMap((m) => [...(m.beats ?? []).flatMap((b) => [...Object.keys(b.pose ?? {}), ...(b.part ? [b.part] : [])]), ...Object.keys(m.tracks ?? {})]).map((p) => p.split(".")[0]));
    console.log(`  parts    ${[...used].sort().join(", ")}`);
    if (!file) continue;
    const pairs = (of: Record<string, unknown>) => Object.entries(of).map(([a, b]) => `${a} -> ${typeof b === "string" ? b : JSON.stringify(b)}`).join(", ");
    console.log(`  layers   ${Object.entries(layers).map(([id, l]) => `${id} (${Object.keys(l.states!).join(", ")})`).join("; ")}`);
    console.log(`  taps     ${pairs(taps)}`);
    console.log(`  drives   ${drives.map((d) => `${d.input} -> ${d.move}`).join(", ")}`);
    console.log(`  sends    ${Object.entries(motions).flatMap(([id, m]) => (m.beats ?? []).filter((b) => b.send).map((b) => `${b.send} (in ${id})`)).join(", ") || "nothing"}`);
    console.log(`  looks    ${Object.entries(motions).map(([id, m]) => [id, [...new Set([m.look, ...(m.beats ?? []).map((b) => b.look)].flatMap((l) => Object.entries(l ?? {}).map(([g, n]) => `${g} ${n}`)))]] as const).filter(([, l]) => l.length).map(([id, l]) => `${id}: ${l.join(", ")}`).join("; ")}`);
  }
} else if (!["art", "import", "rig", "check", "export", "film", "preview", "notes", "build"].includes(command)) {
  fail(`Unknown command "${command}".\n\n${HELP}`);
} else if (!file) {
  fail(`zani ${command} needs a file.`);
} else if (command === "art" || command === "import") {
  const text = readFileSync(file, "utf8");
  const isSvg = /<svg[\s>]/.test(text);
  if (!isSvg && command === "import") fail(`${file} is not an SVG file`);
  const { source, parts, warnings, viewBox } = isSvg ? importSvg(text, basename(file, ".svg")) : { source: text, parts: [], warnings: [], viewBox: undefined };
  const kind = values.for;
  if (kind !== undefined && kind !== "biped" && kind !== "pet" && kind !== "side" && kind !== "quadruped" && kind !== "scene") fail('--for must be "biped", "pet", "side" (a character from the side), "quadruped" (an animal on four legs, from the side) or "scene"');
  if (values.into && command === "import") {
    const target = load(readFileSync(values.into, "utf8"), false, values.into);
    if (!target.doc) {
      print(target, values.into);
      fail(`Put ${values.into} right first`);
    }
    const drawn = redraw(target.text, target.source!, parts);
    writeFileSync(values.into, drawn.text);
    for (const note of drawn.notes) console.log(note);
    print(load(drawn.text, false, values.into), values.into);
    process.exit();
  }
  let art = load(source, false, file);
  if (values.part && art.source) {
    try {
      art = load(JSON.stringify(takeOut(art.source, values.part).character));
    } catch (error) {
      fail((error as Error).message);
    }
  }
  const advice = art.doc ? checkArt(art.doc, art.source!, kind, viewBox) : [];
  const out = values.out ?? file.replace(/\.svg$/, "") + ".motion.json";
  if (command === "import") writeFileSync(out, source, { flag: "wx" });
  for (const w of warnings) console.log(`warning: ${w}`);
  for (const a of advice) console.log(`art: ${a}`);
  if (command === "import") console.log(`Wrote ${out}. For a person or an animal whose pieces have the usual names, let zani rig do the rest. For anything else, set parents and pivots, then add motions. When the drawing changes: zani import ${file} --into ${out}`);
  else {
    if (!art.doc) print(art);
    else if (!warnings.length && !advice.length) console.log("Nothing in the drawing stands in the way.");
    if (!kind) console.log("There is more to check if you say what it is: --for biped, pet, side (a character seen from the side), quadruped (an animal on four legs, seen from the side) or scene.");
  }
} else if (command === "rig") {
  if (values.for !== "biped" && values.for !== "pet" && values.for !== "side" && values.for !== "quadruped") fail('say what it is: --for biped, --for pet, --for side for a person seen from the side, or --for quadruped for an animal on four legs seen from the side');
  const styles = values.for === "biped" || values.for === "pet" ? ["natural", "bouncy"] : [];
  const style = values.style ?? styles[0];
  if (style && !styles.includes(style)) fail(styles.length ? `there is no style "${style}". Choose natural or bouncy` : "--style is for biped and pet");
  const text = readFileSync(file, "utf8");
  const isSvg = /<svg[\s>]/.test(text);
  let art = load(isSvg ? importSvg(text, basename(file, ".svg")).source : text, false, file);
  if (!art.doc) {
    print(art);
    process.exit(1);
  }
  const out = values.out ?? file.replace(/\.svg$/, "") + (isSvg ? ".motion.json" : "");
  let rigged;
  try {
    const { character, scene } = values.part ? takeOut(art.source!, values.part) : { character: art.source!, scene: undefined };
    if (scene) art = load(JSON.stringify(character));
    rigged = rigArt(character, art.doc!, values.for, scene, style);
  } catch (error) {
    fail((error as Error).message);
  }
  writeFileSync(out, rigged.source, { flag: isSvg || values.out ? "wx" : "w" });
  for (const note of rigged.notes) console.log(`note: ${note}`);
  console.log(`Wrote ${out}. It can already move. Next: zani check, then film each motion and put right what looks wrong.`);
} else if (command === "check") {
  const loaded = load(readFileSync(file, "utf8"), true, file);
  if (values.json) console.log(JSON.stringify(loaded.problems, null, 2));
  else {
    print(loaded);
    const count = (level: string) => loaded.problems.filter((p) => p.level === level).length;
    const found = [count("error"), count("warning")];
    const hints = count("hint") ? ` ${count("hint")} hint${count("hint") > 1 ? "s" : ""} to consider.` : "";
    console.log(found.some(Boolean) ? `${found[0]} errors, ${found[1]} warnings.${hints}` : `No problems found.${hints} Now look at it: zani film`);
  }
  if (!loaded.doc) process.exitCode = 1;
} else if (command === "export" && values.format !== "lottie") {
  const { doc } = open();
  if (!values.motion) fail("Choose a motion with --motion <name>");
  if (values.format !== undefined && values.format !== "spritesheet") fail("--format must be spritesheet or lottie");
  const out = values.out ?? "sheet.png";
  if (!/\.png$/i.test(out)) fail("Choose a .png file with -o");
  const atlas = out.slice(0, -4) + ".atlas.json";
  let sheet;
  try {
    sheet = spritesheet(doc, {
      motion: values.motion, width: Number(values.width ?? 256), fps: Number(values.fps ?? 30),
      columns: values.columns === undefined ? undefined : Number(values.columns),
    });
  } catch (error) {
    fail((error as Error).message);
  }
  writeFileSync(out, sheet.png, { flag: "wx" });
  try {
    writeFileSync(atlas, JSON.stringify({ image: basename(out), ...sheet.atlas }, null, 2) + "\n", { flag: "wx" });
  } catch (error) {
    unlinkSync(out);
    throw error;
  }
  console.log(`Wrote ${resolve(out)} and ${resolve(atlas)}`);
} else if (command === "film" && (isPicture(readFileSync(file)) || values.beside)) {
  const crop = values.crop?.split(/[\s,]+/).map(Number);
  if (crop && !(crop.length === 4 && crop.every(Number.isFinite) && crop[2] > 0 && crop[3] > 0)) fail('--crop must be "x,y,width,height" in the picture');
  const picture = readFileSync(values.beside ?? file);
  if (!isPicture(picture)) fail(`${values.beside} is no PNG, JPEG or WebP picture`);
  if (values.beside && isPicture(readFileSync(file))) fail(`${file} is a picture too. --beside compares a drawing with one: zani film art.svg --beside picture.png`);
  const out = values.out ?? "film.png";
  if ([file, values.beside].some((f) => f && resolve(f) === resolve(out))) fail(`${out} is the picture itself. Pick another name with -o`);
  writeFileSync(out, values.beside ? await beside(picture, open().doc, number("width", 900)) : await measured(picture, number("width", 1200), crop));
  console.log(`Wrote ${resolve(out)}`);
} else if (command === "film" || command === "export") {
  const { doc } = open();
  const motion = values.motion === undefined ? -1 : doc.motions.findIndex((m) => m.id === values.motion);
  if (values.motion !== undefined && motion < 0) fail(`No motion called "${values.motion}". It has: ${doc.motions.map((m) => m.id).join(", ")}`);
  if (motion >= 0 && values.play) fail("--motion plays one motion alone, so --play has nothing to act on. Use one or the other");
  const trail = values.trail?.split(",") ?? [];
  for (const id of trail) if (!doc.parts.some((p) => p.id === id)) fail(`No part called "${id}"`);
  const known = (name: string) => doc.inputs.find((i) => i.id === name) ?? fail(`No input called "${name}". It has: ${doc.inputs.map((i) => i.id).join(", ")}`);
  const valueOf = ({ id, type }: { id: string; type: string }, text: string) => {
    if (type === "text") return text;
    const value = text === "true" ? 1 : text === "false" ? 0 : text.trim() === "" ? NaN : Number(text);
    return Number.isFinite(value) ? value : fail(`"${id}" is a ${type}, and "${text}" is not`);
  };
  // Words can have commas in them, so only one with the next entry after it separates.
  const inputs = Object.fromEntries((values.inputs?.split(/,(?=\s*[\w-]+=)/) ?? []).map((item) => {
    const [, name, text] = /^\s*([\w-]+)=(.*)$/s.exec(item) ?? fail(`Can't read "${item}" in --inputs. Use input=value`);
    const input = known(name);
    return [name, input.type === "trigger" ? fail(`"${name}" is a trigger. Fire it with --play "0.3:${name}"`) : valueOf(input, text)];
  }));
  if (values.back !== undefined && !/^#[\da-f]{6}$/i.test(values.back)) fail('--back must be a color such as "#1d2433"');
  const playNumber = (text: string) => {
    const value = Number(text);
    return Number.isFinite(value) ? value : fail(`Invalid number "${text}" in --play`);
  };
  const events = (values.play?.split(/,(?=\s*[\d.]+:)/) ?? []).map((item): FilmOptions["events"][number] => {
    const tap = /^([\d.]+):@([\d.]+)\/([\d.]+)$/.exec(item.trim());
    if (tap) return [playNumber(tap[1]), [playNumber(tap[2]), playNumber(tap[3])]];
    const match = /^([\d.]+):([\w-]+)(?:=(.*))?$/s.exec(item.trimStart());
    if (!match) return fail(`Can't read "${item}" in --play. Use time:trigger, time:input=value or time:@x/y for a tap`);
    const input = known(match[2]);
    if ((input.type === "trigger") !== (match[3] === undefined)) return fail(`"${input.id}" is a ${input.type}, so write ${input.type === "trigger" ? `time:${input.id}` : `time:${input.id}=value`}`);
    const time = playNumber(match[1]);
    return match[3] === undefined ? [time, input.id] : [time, input.id, valueOf(input, match[3])];
  });
  const from = number("from", 0);
  const out = values.out ?? "film.png";
  const crop = values.crop?.split(/[\s,]+/).map(Number);
  if (crop && !(crop.length === 4 && crop.every(Number.isFinite) && crop[2] > 0 && crop[3] > 0)) fail('--crop must be "x,y,width,height" on the canvas');
  const alone = motion < 0 && !doc.layers.length;
  const still = values.rest ? { ...doc, layers: [], drives: [] } : doc;
  const shown = motion >= 0 ? solo(doc, motion) : still;
  const to = number("to", motion >= 0 ? doc.motions[motion].duration : from + 2);
  events.sort((a, b) => a[0] - b[0]);
  if (command === "export") {
    for (const name of ["fps", "columns", "width", "crop", "back", "trail", "frames"] as const) if (values[name] !== undefined) fail(`--${name} has no meaning for a Lottie file`);
    const file = values.out ?? `${values.motion ?? doc.name}.json`;
    if (!/\.json$/i.test(file)) fail("Choose a .json file with -o");
    if (to <= from) fail("--to must be later than --from");
    const whole = motion >= 0 && values.from === undefined && values.to === undefined;
    const loop = whole && doc.motions[motion].loop;
    // What swings along needs a few rounds until each is like the one before.
    const start = loop ? to * Math.ceil(3 / to) : from;
    const { json, left } = lottie(shown, { from: start, to: start + to - from, events, inputs, reduced: values.reduced, loop });
    writeFileSync(file, json, { flag: "wx" });
    console.log(`Wrote ${resolve(file)} (${(json.length / 1024).toFixed(1)} KB, ${(gzipSync(json).length / 1024).toFixed(1)} KB zipped)`);
    if (left.length) console.log(`Left out the words of ${left.join(", ")}: Lottie has no font of the device's own, so let the app write them.`);
    process.exit();
  }
  if (isVideo(out)) {
    const fps = Number(values.fps ?? 30);
    if (!(Number.isInteger(fps) && fps > 0 && fps <= 120)) fail("--fps must be a whole number from 1 to 120");
    if (to <= from) fail("--to must be later than --from");
    if (values.trail || values.frames) fail("--trail and --frames are for pictures, not for a video");
    await video(shown, { from, to, events, width: number("width", 1080), crop, reduced: values.reduced, inputs, back: values.back }, fps, out).catch((error) => fail(error.message));
    console.log(`Wrote ${resolve(out)}`);
    process.exit();
  }
  const image = film(shown, {
    from, to, frames: Math.max(1, Math.round(number("frames", values.rest || alone ? 1 : 12))),
    events, trail, width: number("width", alone ? 600 : 240), crop, reduced: values.reduced, inputs, back: values.back,
    opening: motion < 0 ? [] : doc.motions[motion].events?.filter((e) => e.t === 0).map((e) => `sends ${e.name} at 0.00s`),
  });
  writeFileSync(out, image);
  console.log(`Wrote ${resolve(out)}`);
} else if (command === "preview") {
  serve(resolve(file), number("port", 4810));
} else if (command === "notes") {
  const notes = readNotes(file);
  if (values.done) {
    const note = notes.find((n) => String(n.id) === values.done);
    if (!note) fail(`No note ${values.done}`);
    note.done = true;
    writeNotes(file, notes);
  }
  const open = notes.filter((n) => !n.done);
  for (const n of open) console.log(`#${n.id} ${n.motion} at ${n.time.toFixed(2)}s${n.part ? ` on "${n.part}"` : ""}${n.at ? ` (${n.at.map(Math.round).join(", ")})` : ""}: ${n.text}`);
  if (!open.length) console.log("No open notes.");
} else if (command === "build") {
  const { doc } = open();
  const out = values.out ?? file.replace(/(\.motion)?\.json$/, "") + ".compiled.json";
  if (resolve(out) === resolve(file)) fail("-o would overwrite the source file");
  const json = JSON.stringify(doc);
  writeFileSync(out, json);
  console.log(`Wrote ${out} (${(json.length / 1024).toFixed(1)} KB)`);
}
