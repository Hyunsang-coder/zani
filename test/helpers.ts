import { readFileSync } from "node:fs";
import { compile } from "../src/compile.ts";
import type { Doc } from "../src/doc.ts";
import type { Source } from "../src/source.ts";

export const gamiPath = new URL("../examples/gami/gami.limber.json", import.meta.url).pathname;
export const gamiText = readFileSync(decodeURIComponent(gamiPath), "utf8");

/** A box that stands on the ground, plus whatever the test needs. */
export function box(extra: Partial<Source> = {}): Source {
  return {
    limber: 1, name: "Box", size: [200, 200],
    parts: [
      { id: "root", pivot: [100, 180] },
      { id: "body", parent: "root", pivot: [100, 180], shape: { rect: [70, 120, 60, 60] }, fill: "#336699" },
    ],
    rig: { root: "root", body: "body" },
    ...extra,
  };
}

export function built(source: Source): Doc {
  const { doc, problems } = compile(source);
  if (!doc) throw new Error(problems.map((p) => `${p.path.join(".")}: ${p.message}`).join("\n"));
  return doc;
}
