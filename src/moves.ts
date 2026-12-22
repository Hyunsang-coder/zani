import type { Source, SourceLayer, SourceState, Vec } from "./source.ts";

/** Where a borrowed motion came from, and how much larger this character is than the one it was made for. */
export interface Loan {
  index: number;
  from: string;
  scale: number;
}

/**
 * Lays the motions, inputs and reactions of other files under this one. What the
 * file says itself wins, and whatever this character has no parts for is left out.
 */
export function borrow(
  src: Source, libraries: Record<string, Source>, has: (part: string) => boolean, stature: number | undefined, fail: (index: number, message: string) => never,
): { source: Source; loans: Map<string, Loan> } {
  const loans = new Map<string, Loan>();
  const source: Source = { ...src, motions: { ...src.motions }, inputs: { ...src.inputs }, layers: { ...src.layers }, drives: [...(src.drives ?? [])], taps: { ...src.taps } };
  const { motions, inputs, layers, drives, taps } = source as Required<Source>;

  (src.use ?? []).forEach((entry, index) => {
    const { from, only, scale } = typeof entry === "string" ? { from: entry, only: undefined, scale: undefined } : entry;
    const lib = libraries[from];
    if (!lib) fail(index, `can't find moves called "${from}". \`limber moves\` lists the built-in ones, and a file is written "./name.json"`);
    const [root, head] = ["root", "head"].map((id) => lib.parts?.find((p) => p.id === id)?.pivot?.[1]);
    const size = (scale ?? 1) * (stature !== undefined && root !== undefined && head !== undefined ? stature / (root - head) : src.size[1] / lib.size[1]);
    const starts = new Set(Object.values(lib.layers ?? {}).map((l) => l.states![l.start!].motion));
    for (const name of only ?? []) if (!lib.motions?.[name]) fail(index, `"${from}" has no motion called "${name}". It has ${Object.keys(lib.motions ?? {}).join(", ")}`);
    for (const [id, motion] of Object.entries(lib.motions ?? {})) {
      const wanted = !only || only.includes(id) || starts.has(id);
      if (!wanted || motions[id] || !(motion.needs ?? []).every(has)) continue;
      motions[id] = motion;
      loans.set(id, { index, from, scale: size });
    }

    for (const [id, theirs] of Object.entries(lib.layers ?? {})) {
      const mine = src.layers?.[id];
      const states: Record<string, SourceState> = {};
      for (const [name, state] of Object.entries(theirs.states!)) if (state.motion === undefined || motions[state.motion]) states[name] = state;
      if (!states[theirs.start!]) continue;
      Object.assign(states, mine?.states);
      const kept = (on: Record<string, string> = {}) => Object.fromEntries(Object.entries(on).filter(([, to]) => states[to]));
      for (const [name, state] of Object.entries(states)) {
        if (mine?.states?.[name]) continue;
        states[name] = {
          ...state, on: kept(state.on), when: (state.when ?? []).filter((w) => states[w.to]),
          then: state.then === undefined || states[state.then] ? state.then : theirs.start,
        };
      }
      const layer: SourceLayer = { start: mine?.start ?? theirs.start, on: { ...kept(theirs.on), ...mine?.on }, states };
      layers[id] = layer;
    }

    for (const drive of lib.drives ?? []) {
      const [part, prop] = drive.move.split(".");
      if (!has(part) || src.drives?.some((d) => d.input === drive.input && d.move === drive.move)) continue;
      drives.push(prop === "x" || prop === "y" ? { ...drive, to: (drive.to as Vec).map((v) => v * size) as Vec } : drive);
    }

    const used = new Set(drives.map((d) => d.input));
    for (const layer of Object.values(layers))
      for (const { on, when } of [layer, ...Object.values(layer.states!)] as SourceState[]) for (const name of [...Object.keys(on ?? {}), ...(when ?? []).map((w) => w.input)]) used.add(name);
    for (const [name, value] of Object.entries(lib.inputs ?? {})) if (used.has(name)) inputs[name] ??= value;
    for (const [part, input] of Object.entries(lib.taps ?? {})) if (has(part) && input! in inputs && taps[part] === undefined) taps[part] = input;
  });
  return { source, loans };
}
