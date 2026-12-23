import CoreGraphics
import ImageIO
import XCTest
@testable import Zani

/// Replays what the web player recorded and requires the same outlines and nearly the same pixels.
final class MatchesWebTests: XCTestCase {
    func testGami() throws { try replay("gami") }
    func testExtras() throws { try replay("extras") }
    func testSwitch() throws { try replay("switch") }
    func testGraphics() throws { try replay("graphics") }
    func testStatus() throws { try replay("status") }
    func testFigure() throws { try replay("figure") }
    func testTaps() throws { try replay("taps") }
    func testControls() throws { try replay("controls") }
    func testRoutes() throws { try replay("routes") }
    func testLines() throws { try replay("lines") }
    func testWords() throws { try replay("words") }
    func testOpened() throws { try replay("opened") }
    func testBell() throws { try replay("bell") }
    func testChart() throws { try replay("chart") }
    func testRewound() throws { try replay("rewound") }
    func testStages() throws { try replay("stages") }
    func testTurned() throws { try replay("turned") }
    func testAnimal() throws { try replay("animal") }
    func testStopped() throws { try replay("stopped") }

    func testNewerFormatIsRefused() {
        let text = #"{"format":2,"name":"","size":[1,1],"parts":[],"order":[],"limbs":[],"slots":[],"motions":[],"inputs":[],"layers":[],"drives":[],"taps":[]}"#
        XCTAssertThrowsError(try ZaniDoc(data: Data(text.utf8)))
    }

    /// Fonts differ between platforms, so this checks where the ink is instead of comparing pictures.
    func testTextSitsAroundItsPoint() throws {
        let text = { (align: String, width: String) in
            ##"{"format":1,"name":"","size":[200,100],"parts":[{"id":"t","parent":-1,"x":100,"y":50,"opacity":1,"fill":{"color":"#000000"},"text":{"words":["HHHH"],"at":[0,0],"size":40,"weight":700,"align":"\##(align)","decimals":0\##(width)}}],"order":[0],"limbs":[],"slots":[],"motions":[],"inputs":[],"layers":[],"drives":[],"taps":[]}"##
        }
        func ink(_ json: String) throws -> CGRect {
            let player = ZaniPlayer(try ZaniDoc(data: Data(json.utf8)))
            let data = try pixels(200, 100) { context in
                context.translateBy(x: 0, y: 100)
                context.scaleBy(x: 1, y: -1)
                player.draw(in: context)
            }
            let dark = (0..<200 * 100).filter { data[$0 * 4] < 128 }.map { (x: $0 % 200, y: $0 / 200) }
            let (x, y) = (dark.map(\.x), dark.map(\.y))
            return CGRect(x: x.min()!, y: y.min()!, width: x.max()! + 1 - x.min()!, height: y.max()! + 1 - y.min()!)
        }
        let middle = try ink(text("center", ""))
        XCTAssertEqual(middle.midX, 100, accuracy: 1)
        XCTAssertEqual(middle.midY, 50, accuracy: 1)
        XCTAssertEqual(middle.height, 40 * 0.7, accuracy: 2)
        XCTAssertEqual(try ink(text("left", "")).minX, 100, accuracy: 5)
        XCTAssertEqual(try ink(text("right", "")).maxX, 100, accuracy: 5)
        let two = try ink(text("center", #","width":60,"lines":2"#).replacingOccurrences(of: "HHHH", with: "HH HH"))
        XCTAssertEqual(two.midX, 100, accuracy: 1)
        XCTAssertEqual(two.midY, 50, accuracy: 1)
        XCTAssertEqual(two.height, 40 * (0.7 + 1.25), accuracy: 3)
        let hung = try ink(text("center", #","width":40,"lines":2,"valign":"top""#)
            .replacingOccurrences(of: "HHHH", with: "HH HH").replacingOccurrences(of: #""size":40"#, with: #""size":20"#))
        XCTAssertEqual(hung.midY, 62.5, accuracy: 2)
        let narrow = try ink(text("center", #","width":50"#))
        XCTAssertEqual(narrow.width, 50, accuracy: 5)
        XCTAssertEqual(narrow.midY, 50, accuracy: 1)
    }

    /// The same rows as in `test/text.test.ts`.
    func testLongWordsGoOnToTheNextLine() {
        let cases: [(String, Double, Int, [String])] = [
            ("Herzlichen Glückwunsch zum Quiz", 20, 2, ["Herzlichen", "Glückwunsch zum Quiz"]),
            ("Herzlichen Glückwunsch zum Quiz", 12, 3, ["Herzlichen", "Glückwunsch", "zum Quiz"]),
            ("단어 시험을 모두 끝냈어요", 8, 2, ["단어 시험을", "모두 끝냈어요"]),
            ("単語テスト、よくできました。", 8, 2, ["単語テスト、よ", "くできました。"]),
            ("Glückwunsch", 5, 2, ["Glückwunsch"]),
            ("one  two ", 5, 2, ["one", "two"]),
            ("Straßenbahn-Imbiss", 14, 2, ["Straßenbahn-", "Imbiss"]),
            ("10-20 Uhr", 6, 2, ["10-20", "Uhr"]),
        ]
        for (text, room, lines, rows) in cases { XCTAssertEqual(wrap(text, room: room, lines: lines) { Double($0.count) }.rows, rows) }
        XCTAssertEqual(pieces("「単語」 ok"), ["「単", "語」 ", "ok"])
    }

    private struct Expected: Decodable {
        struct Step: Decodable {
            let tick: Int
            let action: String
            let name: String?
            let at: [Double]?
            let value: Double?
            let words: String?
            enum CodingKeys: CodingKey { case tick, action, name, at, value }
            init(from decoder: Decoder) throws {
                let box = try decoder.container(keyedBy: CodingKeys.self)
                tick = try box.decode(Int.self, forKey: .tick)
                action = try box.decode(String.self, forKey: .action)
                name = try box.decodeIfPresent(String.self, forKey: .name)
                at = try box.decodeIfPresent([Double].self, forKey: .at)
                words = try? box.decode(String.self, forKey: .value)
                value = try? box.decode(Double.self, forKey: .value)
            }
        }
        struct Look: Decodable {
            let tick: Int
            let states: [String]
            let alpha: [Double]
            let outlines: [[[Double]]]
            let words: [String]?
        }
        let inputs: [String: Double]?
        let texts: [String: String]?
        let steps: [Step]
        let looks: [Look]
        let events: [String]
    }

    private func replay(_ name: String) throws {
        let doc = try ZaniDoc(contentsOf: fixture("\(name).json"))
        let expected = try JSONDecoder().decode(Expected.self, from: Data(contentsOf: fixture("\(name).expected.json")))
        let player = ZaniPlayer(doc, inputs: expected.inputs ?? [:], texts: expected.texts ?? [:])
        var events: [String] = []
        player.onEvent = { [unowned player] in events.append("\($0) \(player.ticks)") }
        player.onChange = { [unowned player] in events.append("\($0)=\(String(format: "%.1f", $1)) \(player.ticks)") }
        var looks = expected.looks.makeIterator()
        for step in expected.steps {
            while player.ticks < step.tick { player.step() }
            switch step.action {
            case "fire": player.fire(step.name!)
            case "set":
                if let words = step.words { player.set(step.name!, words) } else { player.set(step.name!, step.value!) }
            case "reduce": player.reduced = true
            case "tap": XCTAssertTrue(player.tap(at: CGPoint(x: step.at![0], y: step.at![1])))
            default: try compare(player, looks.next()!, name)
            }
        }
        XCTAssertEqual(events, expected.events, name)
    }

    private func compare(_ player: ZaniPlayer, _ look: Expected.Look, _ name: String) throws {
        let place = "\(name) at tick \(look.tick)"
        XCTAssertEqual(player.states, look.states, place)
        var worst = 0.0
        for (i, outline) in look.outlines.enumerated() {
            XCTAssertEqual(player.alpha[i], look.alpha[i], accuracy: 0.001, "\(place): opacity of \(player.doc.parts[i].id)")
            for (mine, theirs) in zip(player.outline(i).joined(), outline.joined()) { worst = max(worst, abs(mine - theirs)) }
            XCTAssertEqual(player.outline(i).map(\.count), outline.map(\.count), place)
        }
        XCTAssertLessThan(worst, 0.001, "\(place): outlines differ by \(worst) units")
        if let words = look.words {
            XCTAssertEqual(player.doc.parts.indices.map(player.words), words, place)
            return
        }

        let (width, height) = (Int(player.doc.size[0]), Int(player.doc.size[1]))
        let mine = try pixels(width, height) { context in
            context.translateBy(x: 0, y: CGFloat(height))
            context.scaleBy(x: 1, y: -1)
            player.draw(in: context)
        }
        let source = try XCTUnwrap(CGImageSourceCreateWithURL(fixture("\(name)-\(look.tick).png") as CFURL, nil))
        let image = try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil))
        let theirs = try pixels(width, height) { $0.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height)) }
        var different = 0
        for p in stride(from: 0, to: mine.count, by: 4) where (0..<3).contains(where: { abs(Int(mine[p + $0]) - Int(theirs[p + $0])) > 40 }) {
            different += 1
        }
        // Edges are smoothed differently by Skia and Core Graphics. Anything beyond that is a real difference.
        let share = Double(different) / Double(width * height)
        XCTAssertLessThan(share, 0.002, "\(place): \(different) pixels differ")
        print("\(place): outlines within \(String(format: "%.5f", worst)) units, \(String(format: "%.3f", share * 100))% of pixels differ")
    }

    private func pixels(_ width: Int, _ height: Int, _ draw: (CGContext) -> Void) throws -> [UInt8] {
        var data = [UInt8](repeating: 255, count: width * height * 4)
        try data.withUnsafeMutableBytes { bytes in
            let context = try XCTUnwrap(CGContext(
                data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ))
            draw(context)
        }
        return data
    }

    private func fixture(_ name: String) -> URL {
        Bundle.module.resourceURL!.appendingPathComponent("Fixtures/\(name)")
    }
}
