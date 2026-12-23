import Foundation

/// A compiled animation. Mirrors `src/doc.ts`, so change both together.
public struct ZaniDoc: Decodable, Sendable {
    public let name: String
    public let size: [Double]
    let format: Int
    let parts: [Part]
    let order: [Int]
    let limbs: [Limb]
    let slots: [Slot]
    let motions: [Motion]
    let inputs: [Input]
    let layers: [Layer]
    let drives: [Drive]
    let taps: [Tap]

    public init(data: Data) throws {
        self = try JSONDecoder().decode(ZaniDoc.self, from: data)
        guard format == 1 else {
            throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "This player reads format 1, but the file is format \(format)"))
        }
    }

    public init(contentsOf url: URL) throws {
        try self.init(data: Data(contentsOf: url))
    }

    struct Part: Decodable, Sendable {
        let id: String
        let parent: Int
        let x, y, opacity: Double
        /// Degrees it is turned at rest.
        let rotate: Double?
        let paths: [Contour]?
        let morphs: [[[Double]]]?
        let skin: Skin?
        let turn: Turn?
        let limb: Int?
        let evenOdd: Bool?
        let fill: Paint?
        let stroke: Stroke?
        let tints: [Tint]?
        /// Parts whose shapes it only shows inside of.
        let clip: [Int]?
        let route: Route?
        let jiggle: Jiggle?
        let text: Text?
    }

    struct Text: Decodable, Sendable {
        /// Every second entry is a name whose value goes there: "number" for the part's own, or an input.
        let words: [String]
        /// Relative to the pivot. The middle of the capitals is at y.
        let at: [Double]
        let size, weight: Double
        let font: String?
        let align: String
        /// Anything wider goes on to the next line while there is one, and then shrinks.
        let width: Double?
        let lines: Int?
        /// The line that stays at `at`: the first or the last. Without it, the middle of them all does.
        let valign: String?
        let decimals: Int
        /// A number above this shows as this and a plus.
        let max: Double?
        /// If false, an input at 0 goes on showing what it was before.
        let zero: Bool?
    }

    /// In a head that turns. The first two morphs of the part `of` say how far, and `by` is how far the middle of the face goes then.
    struct Turn: Decodable, Sendable {
        let of: Int
        let by: [Double]
        /// The share of that which the pivot takes, and what each point takes on top of it.
        let pivot: Double
        let points: [[Double]]?
    }

    struct Route: Decodable, Sendable {
        let closed: Bool
        let points: [Double]
        let turns: [Double]?
    }

    struct Contour: Decodable, Sendable {
        let closed: Bool
        let pts: [Double]
    }

    struct Skin: Decodable, Sendable {
        let bones: [Int]
        let weights: [[Double]]
    }

    struct Paint: Decodable, Sendable {
        struct Linear: Decodable, Sendable { let from, to: [Double] }
        struct Radial: Decodable, Sendable { let center: [Double]; let radius: Double }
        struct Stop: Decodable, Sendable { let at: Double; let color: RGBA }
        let color: RGBA?
        let linear: Linear?
        let radial: Radial?
        let stops: [Stop]?
    }

    struct Stroke: Decodable, Sendable {
        let color: RGBA
        let width: Double
        let cap, join: String
        let dash: [Double]?
    }

    struct Tint: Decodable, Sendable {
        let of: String
        let color: RGBA
    }

    struct Jiggle: Decodable, Sendable {
        let stiffness, damping, amount, limit, length, angle: Double
    }

    struct Limb: Decodable, Sendable {
        let upper, lower, target: Int
        let lengths, angles: [Double]
        let bend: Double
    }

    struct Slot: Decodable, Sendable {
        let part, prop: Int
        let snap: Bool?
        /// Scales and shares combine across layers by multiplying from 1. Everything else adds from 0.
        var isFactor: Bool { prop == Prop.scaleX || prop == Prop.scaleY || prop == Prop.driven }
    }

    enum Prop {
        static let x = 0, y = 1, rotate = 2, scaleX = 3, scaleY = 4, opacity = 5, start = 6, end = 7, travel = 8, number = 9, driven = 10, morph = 11
    }

    struct Key: Decodable, Sendable {
        let t, v: Double
        let e: [Double]?
    }

    struct Track: Decodable, Sendable {
        let slot: Int
        let keys: [Key]
    }

    struct Motion: Decodable, Sendable {
        let id: String
        let duration: Double
        let loop: Bool
        let tracks: [Track]
        let events: [Event]?
        let essential: Bool?
    }

    struct Event: Decodable, Sendable {
        let t: Double
        let name: String
    }

    struct Input: Decodable, Sendable {
        let id, type: String
        let value: Double
        let text: String?
        let smooth: Double?
    }

    struct Exit: Decodable, Sendable {
        let input: String
        let to: Int
    }

    /// Holds when everything it asks for does.
    struct Condition: Decodable, Sendable {
        let input: String
        let `is`, above, below: Double?
        /// Only at the moment the value goes up, or down.
        let rises, falls: Bool?
        /// Only when the motion of the state gets to one of these times.
        let at: [Double]?
        /// Instead of the value of the input: whether this layer is in this state.
        let state: [Int]?
        let to: Int
    }

    struct State: Decodable, Sendable {
        let id: String
        let motion, then: Int
        let fade: Double
        let speed: Double?
        let on: [Exit]
        let when: [Condition]
    }

    struct Layer: Decodable, Sendable {
        let id: String
        let start: Int
        let on: [Exit]
        let states: [State]
    }

    struct Drive: Decodable, Sendable {
        let input: String
        let slot: Int
        /// The range of the input. Left out when `is` says which one value counts.
        let from: [Double]?
        let `is`: Double?
        let to: [Double]
        let smooth: Double
    }

    struct Tap: Decodable, Sendable {
        let part: Int
        let input: String
        /// Without one, a trigger is fired and a boolean flipped.
        let value: Double?
        init(from decoder: Decoder) throws {
            var pair = try decoder.unkeyedContainer()
            part = try pair.decode(Int.self)
            input = try pair.decode(String.self)
            value = pair.isAtEnd ? nil : try pair.decode(Double.self)
        }
    }

    /// Written as #rrggbb or #rrggbbaa.
    struct RGBA: Decodable, Sendable {
        let r, g, b, a: Double
        init(r: Double, g: Double, b: Double, a: Double) { (self.r, self.g, self.b, self.a) = (r, g, b, a) }
        init(from decoder: Decoder) throws {
            let text = try decoder.singleValueContainer().decode(String.self)
            var hex = text.dropFirst()
            if hex.count == 6 { hex += "ff" }
            guard text.hasPrefix("#"), hex.count == 8, let value = UInt32(hex, radix: 16) else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "\(text) is not a color"))
            }
            let channel = { (shift: UInt32) in Double((value >> shift) & 0xff) / 255 }
            (r, g, b, a) = (channel(24), channel(16), channel(8), channel(0))
        }
    }
}
