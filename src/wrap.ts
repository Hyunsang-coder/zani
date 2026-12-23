/** Scripts that are written without spaces, so a line can end after almost any character. */
const DENSE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
/** What may not start a line, and what may not end one. */
const CLOSING = /[\u3001\u3002\uff0c\uff0e\uff01\uff1f\uff1a\uff1b\uff09\u300d\u300f\u3011\u3009\u300b\u30fc\u3005\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u30a1\u30a3\u30a5\u30a7\u30a9\u30c3\u30e3\u30e5\u30e7\u30fb\u2026!?,.:;)%]/;
const OPENING = /[\uff08\u300c\u300e\u3010\u3008\u300a(]/;

/** Cuts words into the pieces that have to stay on one line. Spaces stay with what is before them. */
export function pieces(words: string): string[] {
  const out: string[] = [];
  let [before, last] = ["", ""];
  for (const c of words) {
    // Between the halves of a compound, but not in "-5" or "10-20".
    const compound = last === "-" && /\p{L}/u.test(before) && /\p{L}/u.test(c);
    const breaks = /\s/.test(last) ? !/\s/.test(c) : compound || (DENSE.test(last) || DENSE.test(c)) && !/\s/.test(c) && !CLOSING.test(c) && !OPENING.test(last);
    if (!out.length || breaks) out.push(c);
    else out[out.length - 1] += c;
    [before, last] = [last, c];
  }
  return out;
}

/**
 * Breaks words into at most `lines` rows, no wider than `room` if that can be done, and as even as they get.
 * Mirrored in `Wrap.swift`, so change both together.
 */
export function wrap(words: string, room: number, lines: number, measure: (text: string) => number): { rows: string[]; widest: number } {
  const all = pieces(words).map((text) => ({ text, full: measure(text), bare: measure(text.trimEnd()) }));
  const fill = (limit: number) => {
    const rows: { text: string; full: number; bare: number }[] = [];
    for (const { text, full, bare } of all) {
      const row = rows.at(-1);
      if (row && row.full + bare <= limit) Object.assign(row, { text: row.text + text, bare: row.full + bare, full: row.full + full });
      else rows.push({ text, full, bare });
    }
    return rows;
  };
  const widest = (rows: { bare: number }[]) => Math.max(...rows.map((r) => r.bare));
  /** The narrowest that it still fits in with so many rows. */
  const narrowest = (count: number) => {
    let [low, high] = [Math.max(...all.map((p) => p.bare)), all.reduce((sum, p) => sum + p.full, 0)];
    if (fill(low).length <= count) return low;
    for (let k = 0; k < 16; k++) {
      const middle = (low + high) / 2;
      if (fill(middle).length <= count) high = middle;
      else low = middle;
    }
    return high;
  };
  const needed = fill(Math.max(room, narrowest(lines))).length;
  const rows = fill(narrowest(needed));
  return { rows: rows.map((r) => r.text.trimEnd()), widest: widest(rows) };
}
