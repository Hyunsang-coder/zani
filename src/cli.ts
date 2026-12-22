#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Event } from "./checks.ts";
import { builtIn, library, load, readNotes, writeNotes } from "./file.ts";
import type { Loaded } from "./file.ts";
import { film } from "./film.ts";
import type { FilmOptions } from "./film.ts";
import { checkArt } from "./art.ts";
import { importSvg } from "./import-svg.ts";
import { rigArt } from "./rig.ts";
import { fit } from "./moves.ts";
import { solo } from "./player.ts";
import { serve } from "./preview/server.ts";
import { VERBS } from "./verbs.ts";

const HELP = `limber: character animation that agents can write, see and fix

  limber art <file> [--for biped|pet]             See what in a drawing will get in the way of moving it
  limber import <art.svg> [-o file.limber.json]   Turn an SVG into parts, and say the same
  limber rig <file> --for biped|pet               Give a drawing whose pieces are named its joints, so that it can move at once
  limber check <file> [--json]                    Validate, then play every motion looking for mistakes
  limber film <file> [options] [-o film.png]      Draw frames of the motion into one image
      --motion <name>        Play one motion alone. Default: the live state machine
      --play "0.3:poke,1:lookX=0.8"   Fire triggers and set inputs at given times. "0.3:@60/40" taps that point
      --from, --to <seconds>    Default: the whole motion, or 2 seconds
      --frames <n>           Default 12
      --trail <part,part>    Dot the path of these parts. Spacing shows speed
      --width <px>           Width of one frame. Default 240
      --reduced              Show what people who ask for reduced motion get
      --rest                 Show the drawing at rest, without any motion
  limber preview <file> [--port 4810]             Open a page to play, tweak and comment
  limber notes <file> [--done <id>]               Read people's comments, or mark one as dealt with
  limber build <file> [-o file.json]              Compile for the web and Swift players
  limber verbs                                    List the motion verbs
  limber moves [name] [motion]                    List the moves a character can borrow, what one set brings, or one motion in full
      --fit fox.limber.json  Write that motion in this character's own sizes, to copy into its file and change`;

// Bad flags and unreadable files are the caller's to fix, so say what's wrong without a stack trace.
process.on("uncaughtException", (error: NodeJS.ErrnoException) => {
  if (!error.code) throw error;
  fail(error.code === "EEXIST" ? `${error.path} already exists. Pick another name with -o` : error.message);
});

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", short: "o" }, json: { type: "boolean" }, motion: { type: "string" }, play: { type: "string" },
    from: { type: "string" }, to: { type: "string" }, frames: { type: "string" }, trail: { type: "string" },
    width: { type: "string" }, port: { type: "string" }, done: { type: "string" }, for: { type: "string" }, reduced: { type: "boolean" }, rest: { type: "boolean" }, fit: { type: "string" }, help: { type: "boolean", short: "h" },
  },
});
const [command, file, detail] = positionals;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function print({ problems }: Loaded) {
  for (const p of problems) {
    const where = p.path.map((k, i) => (typeof k === "number" ? `[${k}]` : i ? `.${k}` : k)).join("");
    console.log(`${basename(file)}:${p.line} ${p.level}${where ? ` ${where}` : ""}: ${p.message}`);
  }
}

function open(motion = false) {
  const loaded = load(readFileSync(file, "utf8"), motion, file);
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
      if (!motions[detail]) fail(`"${name}" has no motion called "${detail}". It has: ${Object.keys(motions).join(", ")}`);
      let motion = motions[detail];
      if (values.fit) {
        const { doc, source, loans, rig, problems } = load(readFileSync(values.fit, "utf8"), false, values.fit);
        if (!doc) fail(`${values.fit} has errors: ${problems[0].message}`);
        const loan = loans.get(detail);
        if (loan?.from !== name) fail(source!.motions?.[detail] ? `${values.fit} already has its own "${detail}"` : `${values.fit} doesn't borrow "${detail}". Add "use": ["${name}"]`);
        motion = fit(motion, loan, doc.parts.map((p) => p.id), rig, source!.looks);
      } else console.log(`// As it was made. --fit <your file> writes it in your character's own sizes.`);
      console.log(`"${detail}": ${JSON.stringify(motion, null, 2)}`);
      continue;
    }
    console.log(`"use": ["${name}"]\n  motions  ${Object.entries(motions).map(([id, m]) => `${id}${m.loop ? " (loop)" : ""}`).join(", ")}\n  inputs   ${Object.entries(inputs).map(([id, v]) => `${id} (${typeof v === "number" ? "number" : v === "trigger" ? v : "boolean"})`).join(", ")}`);
    const used = new Set(Object.values(motions).flatMap((m) => [...(m.beats ?? []).flatMap((b) => [...Object.keys(b.pose ?? {}), ...(b.part ? [b.part] : [])]), ...Object.keys(m.tracks ?? {})]).map((p) => p.split(".")[0]));
    console.log(`  parts    ${[...used].sort().join(", ")}`);
    if (!file) continue;
    const pairs = (of: Record<string, unknown>) => Object.entries(of).map(([a, b]) => `${a} -> ${b}`).join(", ");
    console.log(`  layers   ${Object.entries(layers).map(([id, l]) => `${id} (${Object.keys(l.states!).join(", ")})`).join("; ")}`);
    console.log(`  taps     ${pairs(taps)}`);
    console.log(`  drives   ${drives.map((d) => `${d.input} -> ${d.move}`).join(", ")}`);
    console.log(`  sends    ${Object.entries(motions).flatMap(([id, m]) => (m.beats ?? []).filter((b) => b.send).map((b) => `${b.send} (in ${id})`)).join(", ") || "nothing"}`);
    console.log(`  looks    ${Object.entries(motions).map(([id, m]) => [id, [...new Set([m.look, ...(m.beats ?? []).map((b) => b.look)].flatMap((l) => Object.entries(l ?? {}).map(([g, n]) => `${g} ${n}`)))]] as const).filter(([, l]) => l.length).map(([id, l]) => `${id}: ${l.join(", ")}`).join("; ")}`);
  }
} else if (!["art", "import", "rig", "check", "film", "preview", "notes", "build"].includes(command)) {
  fail(`Unknown command "${command}".\n\n${HELP}`);
} else if (!file) {
  fail(`limber ${command} needs a file.`);
} else if (command === "art" || command === "import") {
  const text = readFileSync(file, "utf8");
  const isSvg = /<svg[\s>]/.test(text);
  if (!isSvg && command === "import") fail(`${file} is not an SVG file`);
  const { source, warnings, viewBox } = isSvg ? importSvg(text, basename(file, ".svg")) : { source: text, warnings: [], viewBox: undefined };
  const kind = values.for;
  if (kind !== undefined && kind !== "biped" && kind !== "pet") fail('--for must be "biped" or "pet"');
  const art = load(source, false, file);
  const advice = art.doc ? checkArt(art.doc, art.source!, kind, viewBox) : [];
  const out = values.out ?? file.replace(/\.svg$/, "") + ".limber.json";
  if (command === "import") writeFileSync(out, source, { flag: "wx" });
  for (const w of warnings) console.log(`warning: ${w}`);
  for (const a of advice) console.log(`art: ${a}`);
  if (command === "import") console.log(`Wrote ${out}. Next: name the parts. For a person or an animal, let limber rig do the rest. For anything else, set parents and pivots, then add motions.`);
  else {
    if (!art.doc) print(art);
    else if (!warnings.length && !advice.length) console.log("Nothing in the drawing stands in the way.");
    if (!kind) console.log("For a character, add --for biped or --for pet to check its parts and joints too.");
  }
} else if (command === "rig") {
  if (values.for !== "biped" && values.for !== "pet") fail('say what it is: --for biped, or --for pet');
  const text = readFileSync(file, "utf8");
  const isSvg = /<svg[\s>]/.test(text);
  const art = load(isSvg ? importSvg(text, basename(file, ".svg")).source : text, false, file);
  if (!art.doc) {
    print(art);
    process.exit(1);
  }
  const out = values.out ?? file.replace(/\.svg$/, "") + (isSvg ? ".limber.json" : "");
  let rigged;
  try {
    rigged = rigArt(art.source!, art.doc, values.for);
  } catch (error) {
    fail((error as Error).message);
  }
  writeFileSync(out, rigged.source, { flag: isSvg || values.out ? "wx" : "w" });
  for (const note of rigged.notes) console.log(`note: ${note}`);
  console.log(`Wrote ${out}. It can already move. Next: limber check, then film each motion and put right what looks wrong.`);
} else if (command === "check") {
  const loaded = load(readFileSync(file, "utf8"), true, file);
  if (values.json) console.log(JSON.stringify(loaded.problems, null, 2));
  else {
    print(loaded);
    const count = (level: string) => loaded.problems.filter((p) => p.level === level).length;
    const found = [count("error"), count("warning")];
    const hints = count("hint") ? ` ${count("hint")} hint${count("hint") > 1 ? "s" : ""} to consider.` : "";
    console.log(found.some(Boolean) ? `${found[0]} errors, ${found[1]} warnings.${hints}` : `No problems found.${hints} Now look at it: limber film`);
  }
  if (!loaded.doc) process.exitCode = 1;
} else if (command === "film") {
  const { doc } = open();
  const motion = values.motion === undefined ? -1 : doc.motions.findIndex((m) => m.id === values.motion);
  if (values.motion !== undefined && motion < 0) fail(`No motion called "${values.motion}". It has: ${doc.motions.map((m) => m.id).join(", ")}`);
  if (motion >= 0 && values.play) fail("--motion plays one motion alone, so --play has nothing to act on. Use one or the other");
  const trail = values.trail?.split(",") ?? [];
  for (const id of trail) if (!doc.parts.some((p) => p.id === id)) fail(`No part called "${id}"`);
  const events = (values.play?.split(",") ?? []).map((item): FilmOptions["events"][number] => {
    const tap = /^([\d.]+):@([\d.]+)\/([\d.]+)$/.exec(item.trim());
    if (tap) return [Number(tap[1]), [Number(tap[2]), Number(tap[3])]];
    const match = /^([\d.]+):([\w-]+)(?:=(.+))?$/.exec(item.trim());
    if (!match) return fail(`Can't read "${item}" in --play. Use time:trigger, time:input=value or time:@x/y for a tap`);
    const input = doc.inputs.find((i) => i.id === match[2]);
    if (!input) return fail(`No input called "${match[2]}". It has: ${doc.inputs.map((i) => i.id).join(", ")}`);
    if ((input.type === "trigger") !== (match[3] === undefined)) return fail(`"${input.id}" is a ${input.type}, so write ${input.type === "trigger" ? `time:${input.id}` : `time:${input.id}=value`}`);
    return match[3] === undefined ? [Number(match[1]), input.id] : [Number(match[1]), input.id, Number(match[3] === "true" ? 1 : match[3] === "false" ? 0 : match[3])];
  });
  const from = number("from", 0);
  const out = values.out ?? "film.png";
  const still = values.rest ? { ...doc, layers: [], drives: [] } : doc;
  const image = film(motion >= 0 ? solo(doc, motion) : still, {
    from, to: number("to", motion >= 0 ? doc.motions[motion].duration : from + 2), frames: Math.max(1, Math.round(number("frames", values.rest ? 1 : 12))),
    events: events.sort((a, b) => a[0] - b[0]), trail, width: number("width", 240), reduced: values.reduced,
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
  const out = values.out ?? file.replace(/(\.limber)?\.json$/, "") + ".compiled.json";
  if (resolve(out) === resolve(file)) fail("-o would overwrite the source file");
  const json = JSON.stringify(doc);
  writeFileSync(out, json);
  console.log(`Wrote ${out} (${(json.length / 1024).toFixed(1)} KB)`);
}
