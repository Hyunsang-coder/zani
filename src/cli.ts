#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Event } from "./checks.ts";
import { builtIn, library, load, readNotes, writeNotes } from "./file.ts";
import type { Loaded } from "./file.ts";
import { film } from "./film.ts";
import { importSvg } from "./import-svg.ts";
import { solo } from "./player.ts";
import { serve } from "./preview/server.ts";
import { VERBS } from "./verbs.ts";

const HELP = `limber: character animation that agents can write, see and fix

  limber import <art.svg> [-o file.limber.json]   Turn an SVG into named parts
  limber check <file> [--json]                    Validate, then play every motion looking for mistakes
  limber film <file> [options] [-o film.png]      Draw frames of the motion into one image
      --motion <name>        Play one motion alone. Default: the live state machine
      --play "0.3:poke,1:lookX=0.8"   Fire triggers and set inputs at given times
      --from, --to <seconds>    Default: the whole motion, or 2 seconds
      --frames <n>           Default 12
      --trail <part,part>    Dot the path of these parts. Spacing shows speed
      --width <px>           Width of one frame. Default 240
      --reduced              Show what people who ask for reduced motion get
  limber preview <file> [--port 4810]             Open a page to play, tweak and comment
  limber notes <file> [--done <id>]               Read people's comments, or mark one as dealt with
  limber build <file> [-o file.json]              Compile for the web and Swift players
  limber verbs                                    List the motion verbs
  limber moves [name]                             List the ready-made moves that a character can borrow`;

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
    width: { type: "string" }, port: { type: "string" }, done: { type: "string" }, reduced: { type: "boolean" }, help: { type: "boolean", short: "h" },
  },
});
const [command, file] = positionals;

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
    const { motions = {}, inputs = {} } = library(name);
    console.log(`"use": ["${name}"]\n  motions  ${Object.entries(motions).map(([id, m]) => `${id}${m.loop ? " (loop)" : ""}`).join(", ")}\n  inputs   ${Object.entries(inputs).map(([id, v]) => `${id} (${typeof v === "number" ? "number" : v === "trigger" ? v : "boolean"})`).join(", ")}`);
    const used = new Set(Object.values(motions).flatMap((m) => [...(m.beats ?? []).flatMap((b) => [...Object.keys(b.pose ?? {}), ...(b.part ? [b.part] : [])]), ...Object.keys(m.tracks ?? {})]).map((p) => p.split(".")[0]));
    console.log(`  parts    ${[...used].sort().join(", ")}`);
  }
} else if (!["import", "check", "film", "preview", "notes", "build"].includes(command)) {
  fail(`Unknown command "${command}".\n\n${HELP}`);
} else if (!file) {
  fail(`limber ${command} needs a file.`);
} else if (command === "import") {
  const svg = readFileSync(file, "utf8");
  if (!/<svg[\s>]/.test(svg)) fail(`${file} is not an SVG file`);
  const { source, warnings } = importSvg(svg, basename(file, ".svg"));
  const out = values.out ?? file.replace(/\.svg$/, "") + ".limber.json";
  writeFileSync(out, source, { flag: "wx" });
  for (const w of warnings) console.log(`warning: ${w}`);
  console.log(`Wrote ${out}. Next: name the parts, set their parents and pivots, then add motions.`);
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
  const events = (values.play?.split(",") ?? []).map((item): Event => {
    const match = /^([\d.]+):([\w-]+)(?:=(.+))?$/.exec(item.trim());
    if (!match) return fail(`Can't read "${item}" in --play. Use time:trigger or time:input=value`);
    const input = doc.inputs.find((i) => i.id === match[2]);
    if (!input) return fail(`No input called "${match[2]}". It has: ${doc.inputs.map((i) => i.id).join(", ")}`);
    if ((input.type === "trigger") !== (match[3] === undefined)) return fail(`"${input.id}" is a ${input.type}, so write ${input.type === "trigger" ? `time:${input.id}` : `time:${input.id}=value`}`);
    return match[3] === undefined ? [Number(match[1]), input.id] : [Number(match[1]), input.id, Number(match[3] === "true" ? 1 : match[3] === "false" ? 0 : match[3])];
  });
  const from = number("from", 0);
  const out = values.out ?? "film.png";
  const image = film(motion >= 0 ? solo(doc, motion) : doc, {
    from, to: number("to", motion >= 0 ? doc.motions[motion].duration : from + 2), frames: Math.max(1, Math.round(number("frames", 12))),
    events: events.sort((a, b) => a[0] - b[0]), trail, width: number("width", 240), reduced: values.reduced,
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
