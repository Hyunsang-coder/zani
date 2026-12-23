import Foundation

/// Scripts that are written without spaces, so a line can end after almost any character.
private func isDense(_ c: Character) -> Bool {
    guard let v = c.unicodeScalars.first?.value else { return false }
    return (0x3040...0x30ff).contains(v) || (0x3400...0x4dbf).contains(v) || (0x4e00...0x9fff).contains(v) || (0xf900...0xfaff).contains(v)
}
/// What may not start a line, and what may not end one.
private let closing = Set("\u{3001}\u{3002}\u{ff0c}\u{ff0e}\u{ff01}\u{ff1f}\u{ff1a}\u{ff1b}\u{ff09}\u{300d}\u{300f}\u{3011}\u{3009}\u{300b}\u{30fc}\u{3005}\u{3041}\u{3043}\u{3045}\u{3047}\u{3049}\u{3063}\u{3083}\u{3085}\u{3087}\u{30a1}\u{30a3}\u{30a5}\u{30a7}\u{30a9}\u{30c3}\u{30e3}\u{30e5}\u{30e7}\u{30fb}\u{2026}!?,.:;)%")
private let opening = Set("\u{ff08}\u{300c}\u{300e}\u{3010}\u{3008}\u{300a}(")

/// Cuts words into the pieces that have to stay on one line. Spaces stay with what is before them.
func pieces(_ words: String) -> [String] {
    var out: [String] = []
    var (before, last): (Character, Character) = ("0", "0")
    for c in words {
        // Between the halves of a compound, but not in "-5" or "10-20".
        let compound = last == "-" && before.isLetter && c.isLetter
        let breaks = last.isWhitespace ? !c.isWhitespace : compound || (isDense(last) || isDense(c)) && !c.isWhitespace && !closing.contains(c) && !opening.contains(last)
        if out.isEmpty || breaks { out.append(String(c)) } else { out[out.count - 1].append(c) }
        (before, last) = (last, c)
    }
    return out
}

private func trimmed(_ text: String) -> String {
    String(text.reversed().drop(while: \.isWhitespace).reversed())
}

/// Breaks words into at most `lines` rows, no wider than `room` if that can be done, and as even as they get.
/// Mirrors `src/wrap.ts`, so change both together.
func wrap(_ words: String, room: Double, lines: Int, measure: (String) -> Double) -> (rows: [String], widest: Double) {
    typealias Row = (text: String, full: Double, bare: Double)
    let all: [Row] = pieces(words).map { ($0, measure($0), measure(trimmed($0))) }
    let fill = { (limit: Double) -> [Row] in
        var rows: [Row] = []
        for piece in all {
            if let row = rows.last, row.full + piece.bare <= limit {
                rows[rows.count - 1] = (row.text + piece.text, row.full + piece.full, row.full + piece.bare)
            } else {
                rows.append(piece)
            }
        }
        return rows
    }
    /// The narrowest that it still fits in with so many rows.
    let narrowest = { (count: Int) -> Double in
        var (low, high) = (all.map(\.bare).max() ?? 0, all.reduce(0) { $0 + $1.full })
        if fill(low).count <= count { return low }
        for _ in 0..<16 {
            let middle = (low + high) / 2
            if fill(middle).count <= count { high = middle } else { low = middle }
        }
        return high
    }
    let needed = fill(max(room, narrowest(lines))).count
    let rows = fill(narrowest(needed))
    return (rows.map { trimmed($0.text) }, rows.map(\.bare).max() ?? 0)
}
