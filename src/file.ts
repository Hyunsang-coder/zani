import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { applyEdits, findNodeAtLocation, modify, parseTree, getNodeValue, printParseErrorCode } from "jsonc-parser";
import type { Node, ParseError } from "jsonc-parser";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { checkMotion } from "./checks.ts";
import { compile } from "./compile.ts";
import type { Doc } from "./doc.ts";
import type { Loan } from "./moves.ts";
import type { Path, Problem, Rig, Source } from "./source.ts";

export interface Loaded {
  text: string;
  source: Source | null;
  doc: Doc | null;
  problems: (Problem & { line: number })[];
  /** The files its moves are borrowed from, by the names it uses for them. */
  libraries: Record<string, Source>;
  loans: Map<string, Loan>;
  rig: Rig;
}

/** The sets of moves that come with this package. */
const MOVES = fileURLToPath(new URL("../moves/", import.meta.url));

export const builtIn = () => readdirSync(MOVES).map((name) => name.replace(/\.json$/, ""));

export const library = (name: string, folder = ".") =>
  getNodeValue(parseTree(readFileSync(/[./]/.test(name) ? resolve(folder, name) : `${MOVES}${name}.json`, "utf8"), [], { allowTrailingComma: true })!) as Source;

/** Reads what a file borrows. What can't be found is left out, and the compiler says so at the line that asks for it. */
function borrowed(source: Source, folder: string): Record<string, Source> {
  const libraries: Record<string, Source> = {};
  for (const entry of Array.isArray(source.use) ? source.use : []) {
    const name = typeof entry === "string" ? entry : String(entry?.from);
    try {
      libraries[name] = library(name, folder);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return libraries;
}

/** Reads and compiles source text. Comments and trailing commas are allowed. */
export function load(text: string, motion = false, file = "."): Loaded {
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true });
  const lineAt = (offset: number) => text.slice(0, offset).split("\n").length;
  if (errors.length || !tree) {
    const problems = errors.map((e) => ({
      level: "error" as const, path: [], line: lineAt(e.offset), message: `not valid JSON: ${printParseErrorCode(e.error)}`,
    }));
    return { text, source: null, doc: null, problems, libraries: {}, loans: new Map(), rig: {} };
  }
  const source = getNodeValue(tree) as Source;
  const libraries = borrowed(source, dirname(file));
  const { doc, problems, rig, loans } = compile(source, libraries);
  if (doc && motion) problems.push(...checkMotion(doc, rig));
  return { text, source, doc, libraries, loans, rig, problems: problems.map((p) => ({ ...p, line: lineAt(locate(tree, p.path).offset) })) };
}

/** The node at a path, or the closest one above it that exists. */
function locate(tree: Node, path: Path): Node {
  for (let n = path.length; n > 0; n--) {
    const node = findNodeAtLocation(tree, path.slice(0, n));
    if (node) return node.parent?.type === "property" ? node.parent : node;
  }
  return tree;
}

/** Changes one value in a source file and leaves the rest of the text as it was written. */
export function edit(text: string, path: Path, value: unknown): string {
  // The library's own formatting would spread a one-line part over many lines, so place new fields by hand.
  return applyEdits(text, modify(text, path, value, {}).map((e) => {
    if (e.length || !e.content.startsWith(",")) return e;
    const line = text.slice(text.lastIndexOf("\n", e.offset - 1) + 1, e.offset);
    const shared = /^\s*[{[]/.test(line) || !/^\s/.test(line);
    return { ...e, content: `,${shared ? " " : `\n${/^\s*/.exec(line)![0]}`}${e.content.slice(1)}` };
  }));
}

export interface Note {
  id: number;
  text: string;
  /** What was playing when it was written. */
  motion: string;
  time: number;
  /** Where it points, in canvas units, and the part found there. */
  at?: [number, number];
  part?: string;
  done?: boolean;
}

export const notesPath = (file: string) => file.replace(/(\.limber)?\.json$/, "") + ".notes.json";

export function readNotes(file: string): Note[] {
  try {
    return JSON.parse(readFileSync(notesPath(file), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function writeNotes(file: string, notes: Note[]) {
  writeFileSync(notesPath(file), JSON.stringify(notes, null, 2) + "\n");
}
