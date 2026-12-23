import type { Doc } from "../doc.ts";
import { Player } from "../player.ts";

/** What has to be the same for one drawing to take over from another in the middle of a motion. */
const workings = (doc: Doc) => JSON.stringify([doc.slots, doc.inputs, doc.layers, doc.drives.length, doc.motions.map((m) => [m.id, m.tracks.map((t) => t.slot)])]);

/** A player for a changed drawing that goes on where another one is, or starts from the beginning if too much has changed. */
export function resume(doc: Doc, from: Player): Player {
  const next = new Player(doc);
  if (workings(doc) !== workings(from.doc)) return next;
  for (const field of ["ticks", "inputs", "last", "eased", "kept", "texts", "fired", "layers", "drives"] as const) (next as never as Record<string, unknown>)[field] = from[field as "ticks"];
  return next;
}
