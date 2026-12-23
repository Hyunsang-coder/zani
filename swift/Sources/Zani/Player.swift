import CoreGraphics
import Foundation

/// Runs a compiled animation. Mirrors `src/player.ts` step for step, so the same
/// inputs at the same ticks give the same picture. Use it from one thread.
public final class ZaniPlayer {
    typealias Doc = ZaniDoc
    typealias Prop = ZaniDoc.Prop

    static let tick = 1.0 / 120
    private static let fadeRate = 6.64
    /// A shorter piece of a line would show as nothing but the dots of its round ends.
    private static let stub = 0.005
    /// Farther than this in one tick, as a share of the canvas, is not a movement any more.
    private static let leap = 0.1

    public let doc: ZaniDoc
    /// Hears the names that motions send as they play.
    public var onEvent: ((String) -> Void)?
    /// Hears what every tap sets an input to, even if it was that already. A switch is 1 or 0.
    public var onChange: ((String, Double) -> Void)?
    /// Holds still what would move, for people who ask for less motion. Fades, colors and faces still change.
    /// `ZaniView` sets it from the system's Reduce Motion setting.
    public var reduced = false
    /// x' = ax + cy + tx, y' = bx + dy + ty.
    struct Matrix {
        var a = 1.0, b = 0.0, c = 0.0, d = 1.0, tx = 0.0, ty = 0.0
        func apply(_ x: Double, _ y: Double) -> (Double, Double) { (a * x + c * y + tx, b * x + d * y + ty) }
    }

    private(set) var world: [Matrix]
    private(set) var alpha: [Double]
    private(set) var ticks = 0

    private struct LayerRun {
        var state: Int
        var time = 0.0
        /// How fast it plays by now, on the way to the state's speed by `turn` a second.
        var pace = 1.0
        var turn = 0.0
        let slots: [Int]
        var out: [Double] = []
        var before: [Double] = []
        var gap: [Double]
        var gapSpeed: [Double]
        var fadeTime = 0.0
        var fadeRate = 0.0
        /// Just entered, so events at time 0 are still to come.
        /// Whoever opened this knows the state it starts in, so what it sends at time 0 is no news.
        var fresh = false
    }

    private struct JiggleRun {
        var angle = 0.0, speed = 0.0
        var x: [Double] = [], y: [Double] = []
        var turn = 0.0, turnStep = 0.0
    }

    private var inputs: [String: Double] = [:]
    /// Where the numbers that take their time are by now.
    private var eased: [String: (value: Double, speed: Double)] = [:]
    /// The inputs as they were at the last step, to tell which way they went.
    private var last: [String: Double] = [:]
    /// What each input was when it was last not 0.
    private var kept: [String: Double] = [:]
    private var texts: [String: String] = [:]
    private var fired: Set<String> = []
    private var layers: [LayerRun] = []
    private var jiggles: [Int: JiggleRun] = [:]
    private var drives: [(value: Double, speed: Double)] = []
    private var values: [Double]
    private var props: [[Double]]
    private var restX: [Double]
    private var restY: [Double]
    /// Per part: how much of what drives set gets through.
    private var share: [Double]
    private var debt = 0.0

    /// `inputs` are values that hold from the start: everything is where they lead to, with nothing left to play. A switch is 1 or 0.
    /// `texts` are the words for inputs that are shown as they are.
    public init(_ doc: ZaniDoc, inputs given: [String: Double] = [:], texts words: [String: String] = [:]) {
        self.doc = doc
        let count = doc.parts.count
        world = Array(repeating: Matrix(), count: count)
        alpha = Array(repeating: 0, count: count)
        values = Array(repeating: 0, count: doc.slots.count)
        props = doc.parts.map { [0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1] + Array(repeating: 0, count: ($0.morphs?.count ?? 0) + ($0.tints?.count ?? 0)) }
        share = Array(repeating: 1, count: count)
        restX = Array(repeating: 0, count: count)
        restY = Array(repeating: 0, count: count)
        for input in doc.inputs { (inputs[input.id], texts[input.id]) = (input.value, input.text) }
        inputs.merge(given) { $1 }
        kept = inputs.filter { $1 != 0 }
        last = inputs
        for input in doc.inputs where input.smooth != nil { eased[input.id] = (inputs[input.id] ?? 0, 0) }
        texts.merge(words) { $1 }
        for i in doc.order {
            let part = doc.parts[i]
            restX[i] = part.x + (part.parent < 0 ? 0 : restX[part.parent])
            restY[i] = part.y + (part.parent < 0 ? 0 : restY[part.parent])
            if part.jiggle != nil { jiggles[i] = JiggleRun() }
        }
        for layer in doc.layers {
            let used = Set(layer.states.filter { $0.motion >= 0 }.flatMap { doc.motions[$0.motion].tracks.map(\.slot) })
            let zeros = Array(repeating: 0.0, count: used.count)
            var run = LayerRun(state: layer.start, pace: layer.states[layer.start].speed ?? 1, slots: used.sorted(), gap: zeros, gapSpeed: zeros)
            run.out = pose(run, layer.states[layer.start].motion, 0)
            run.before = run.out
            layers.append(run)
        }
        if !given.isEmpty { layers.indices.forEach(arrive) }
        drives = doc.drives.map { (driveTarget($0), 0) }
        combine()
        solve()
    }

    public func fire(_ trigger: String) {
        fired.insert(trigger)
    }

    public func set(_ input: String, _ value: Double) {
        inputs[input] = value
        if value != 0 { kept[input] = value }
    }

    public func set(_ input: String, _ value: Bool) {
        set(input, value ? 1 : 0)
    }

    public func set(_ input: String, _ words: String) {
        texts[input] = words
    }

    /// The current state's name in each layer.
    public var states: [String] {
        layers.enumerated().map { doc.layers[$0.offset].states[$0.element.state].id }
    }

    public func advance(by seconds: Double) {
        debt = min(debt + seconds, 0.25)
        while debt >= Self.tick - 1e-9 {
            step()
            debt -= Self.tick
        }
    }

    func step() {
        ticks += 1
        var sent: [String] = []
        for (i, layer) in doc.layers.enumerated() {
            if let next = nextState(i) { enter(i, next) }
            let before = layers[i].fresh ? -2e-6 : layers[i].time
            layers[i].fresh = false
            let (motion, speed) = (layer.states[layers[i].state].motion, layer.states[layers[i].state].speed ?? 1)
            let more = speed - layers[i].pace
            let most = layers[i].turn * Self.tick
            layers[i].pace = abs(more) <= most ? speed : layers[i].pace + (more > 0 ? most : -most)
            layers[i].time += Self.tick * layers[i].pace
            sent += passed(motion, before, layers[i].time)
            layers[i].fadeTime += Self.tick
            let run = layers[i]
            let target = pose(run, motion, run.time, speed)
            let decay = run.fadeRate > 0 ? exp(-run.fadeRate * run.fadeTime) : 0
            layers[i].before = run.out
            layers[i].out = target.indices.map { k in
                target[k] + (run.gap[k] + (run.gapSpeed[k] + run.fadeRate * run.gap[k]) * run.fadeTime) * decay
            }
        }
        fired.removeAll()
        last = inputs
        for input in doc.inputs {
            guard let smooth = input.smooth else { continue }
            let target = inputs[input.id] ?? 0
            var run = eased[input.id]!
            approach(&run, target, reduced ? 0 : smooth)
            // Arrives in the end, so that a condition on the very number it goes to can hold.
            if abs(target - run.value) < 1e-4 && abs(run.speed) < 1e-3 { run = (target, 0) }
            eased[input.id] = run
        }
        for (i, drive) in doc.drives.enumerated() {
            approach(&drives[i], driveTarget(drive), reduced && travels(drive.slot) ? 0 : drive.smooth)
        }
        combine()
        solve()
        // Told last, so that a listener can fire a trigger for the next step.
        for name in sent { onEvent?(name) }
    }

    /// What there is to see of an input: a number that takes its time may not have reached what the app set.
    private func now(_ input: String) -> Double {
        eased[input]?.value ?? inputs[input] ?? 0
    }

    /// One tick on the way to a value, which takes roughly `smooth` seconds.
    private func approach(_ run: inout (value: Double, speed: Double), _ target: Double, _ smooth: Double) {
        guard smooth > 0 else { return run = (target, 0) }
        let w = 4 / smooth
        run.speed += (w * w * (target - run.value) - 2 * w * run.speed) * Self.tick
        run.value += run.speed * Self.tick
    }

    /// What a text part says now.
    func words(_ i: Int) -> String {
        guard let text = doc.parts[i].text else { return "" }
        let count = { (value: Double) -> String in
            if let max = text.max, value > max { return self.digits(max, text.decimals) + "+" }
            return self.digits(value, text.decimals)
        }
        return text.words.enumerated().map { k, word in
            if k % 2 == 0 { return word }
            if word == "number" { return count(props[i][Prop.number]) }
            if let words = texts[word] { return words }
            let now = self.now(word)
            return count(now == 0 && text.zero == false ? kept[word] ?? 0 : now)
        }.joined()
    }

    /// Writes a number the way the device's language does.
    private func digits(_ value: Double, _ decimals: Int) -> String {
        let scale = pow(10, Double(decimals))
        // Adding 0 turns -0 into 0.
        return ((value * scale + 0.5).rounded(.down) / scale + 0).formatted(.number.precision(.fractionLength(decimals)))
    }

    /// World-space contours of a part after morphing and skinning.
    func outline(_ i: Int) -> [[Double]] {
        let part = doc.parts[i]
        guard let paths = part.paths else { return [] }
        if let limb = part.limb.map({ doc.limbs[$0] }) {
            let joint = { (p: Int) in (self.world[p].tx, self.world[p].ty) }
            return [limbCurve(joint(limb.upper), joint(limb.lower), joint(limb.target))]
        }
        return paths.enumerated().map { c, contour in
            var pts = contour.pts
            for (m, morph) in (part.morphs ?? []).enumerated() {
                let w = props[i][Prop.morph + m]
                if w != 0 { for k in pts.indices { pts[k] += morph[c][k] * w } }
            }
            if let turn = part.turn, let points = turn.points {
                let (x, y) = turned(turn)
                for k in pts.indices { pts[k] += points[c][k / 2] * (k % 2 == 0 ? x : y) }
            }
            for k in stride(from: 0, to: pts.count, by: 2) {
                let (px, py) = (pts[k], pts[k + 1])
                guard let skin = part.skin else {
                    (pts[k], pts[k + 1]) = world[i].apply(px, py)
                    continue
                }
                var (sx, sy) = (0.0, 0.0)
                for (b, bone) in skin.bones.enumerated() {
                    let w = skin.weights[c][(k / 2) * skin.bones.count + b]
                    let (x, y) = world[bone].apply(px - restX[bone], py - restY[bone])
                    sx += w * x
                    sy += w * y
                }
                (pts[k], pts[k + 1]) = (sx, sy)
            }
            return pts
        }
    }

    /// How far the middle of a face has gone with its head.
    private func turned(_ turn: Doc.Turn) -> (Double, Double) {
        (props[turn.of][Prop.morph] * turn.by[0], props[turn.of][Prop.morph + 1] * turn.by[1])
    }

    /// How wide a part's stroke is now, with the scale of the part and its parents.
    func strokeWidth(_ i: Int) -> Double {
        let m = world[i]
        return (doc.parts[i].stroke?.width ?? 0) * abs(m.a * m.d - m.b * m.c).squareRoot()
    }

    /// The lengths of a part's dashes and gaps now. Empty for a solid line.
    func dash(_ i: Int) -> [Double] {
        guard let stroke = doc.parts[i].stroke, let dash = stroke.dash else { return [] }
        return dash.map { $0 * strokeWidth(i) / stroke.width }
    }

    /// What to stroke when only some of the line is drawn, or nil for all of it.
    func trimmed(_ i: Int) -> [Cut]? {
        let (start, end) = (min(1, max(0, props[i][Prop.start])), min(1, max(0, 1 + props[i][Prop.end])))
        if start <= 0 && end >= 1 { return nil }
        if end - start < Self.stub { return [] }
        return trim(outline(i).enumerated().map { doc.parts[i].paths![$0.offset].closed ? shut($0.element) : $0.element }, start, end)
    }

    /// How far a fill or stroke has moved towards each of its tints.
    func tints(_ i: Int, of kind: String) -> [(color: ZaniDoc.RGBA, weight: Double)] {
        let part = doc.parts[i]
        let first = Prop.morph + (part.morphs?.count ?? 0)
        return (part.tints ?? []).enumerated().compactMap { k, tint in
            let weight = props[i][first + k]
            return tint.of == kind && weight != 0 ? (tint.color, weight) : nil
        }
    }

    private func isDrawn(_ i: Int, at point: CGPoint) -> Bool {
        let part = doc.parts[i]
        guard part.fill != nil || part.stroke != nil, alpha[i] > 0.01 else { return false }
        if (part.clip ?? []).contains(where: { !path($0).contains(point) }) { return false }
        let outline = path(i)
        if part.fill != nil, outline.contains(point) { return true }
        return part.stroke != nil && outline
            .copy(strokingWithWidth: strokeWidth(i), lineCap: .round, lineJoin: .round, miterLimit: 10)
            .contains(point)
    }

    /// Does what a tap on the part under a point is for, or on its nearest ancestor that is for something.
    @discardableResult
    public func tap(at point: CGPoint) -> Bool {
        var i = doc.parts.indices.last { isDrawn($0, at: point) } ?? -1
        while i >= 0 {
            let hits = doc.taps.filter { $0.part == i }
            for hit in hits { touch(hit.input, hit.value) }
            if !hits.isEmpty { return true }
            i = doc.parts[i].parent
        }
        return false
    }

    private func touch(_ input: String, _ value: Double?) {
        if value == nil, doc.inputs.first(where: { $0.id == input })?.type == "trigger" { return fire(input) }
        let now = value ?? (inputs[input] ?? 0 == 0 ? 1 : 0)
        set(input, now)
        onChange?(input, now)
    }

    private func driveTarget(_ drive: Doc.Drive) -> Double {
        let now = drive.from == nil ? inputs[drive.input] ?? 0 : self.now(drive.input)
        let u = drive.from.map { (now - $0[0]) / ($0[1] - $0[0]) } ?? (now == drive.is ? 1 : 0)
        return drive.to[0] + (drive.to[1] - drive.to[0]) * min(1, max(0, u))
    }

    private func nextState(_ i: Int, settled: Bool = false) -> Int? {
        let layer = doc.layers[i]
        let state = layer.states[layers[i].state]
        if let exit = (state.on + layer.on).first(where: { fired.contains($0.input) }) { return exit.to }
        if let to = wanted(layers[i], state, settled) { return to }
        let duration = state.motion < 0 ? 0 : doc.motions[state.motion].duration
        let (time, speed) = (layers[i].time, state.speed ?? 1)
        return state.then >= 0 && (speed < 0 ? time <= 1e-9 : speed > 0 && time >= duration - 1e-9) ? state.then : nil
    }

    /// Where the values of the inputs lead from a state, or nil if they leave it as it is. Once all has settled, every moment has come.
    private func wanted(_ run: LayerRun, _ state: Doc.State, _ settled: Bool) -> Int? {
        let found = state.when.first { condition in
            let other = condition.state.map { layers[$0[0]].state == $0[1] ? 1.0 : 0 }
            let (now, before) = (other ?? inputs[condition.input] ?? 0, last[condition.input] ?? 0)
            if let at = condition.at, !settled {
                let m = doc.motions[state.motion]
                let since = run.time - Self.tick * run.pace
                if !at.contains(where: { rounds(m, run.time, $0) != rounds(m, since, $0) }) { return false }
            }
            if let value = condition.is, now != value { return false }
            if let low = condition.above, self.now(condition.input) <= low { return false }
            if let high = condition.below, self.now(condition.input) >= high { return false }
            if condition.rises == true, now <= before { return false }
            if condition.falls == true, now >= before { return false }
            return true
        }
        // Something that happens can start a state over. Something that is merely so can't.
        guard let found, found.to != run.state || found.rises == true || found.falls == true else { return nil }
        return found.to
    }

    /// Goes to the end of wherever the inputs lead, unless they leave the first state as it is: then that still has to play.
    private func arrive(_ i: Int) {
        let states = doc.layers[i].states
        for hop in states.indices {
            guard let next = hop > 0 ? nextState(i, settled: true) : wanted(layers[i], states[layers[i].state], true) else { break }
            let motion = states[next].motion
            layers[i].state = next
            layers[i].time = motion < 0 || doc.motions[motion].loop || (states[next].speed ?? 1) < 0 ? 0 : doc.motions[motion].duration
        }
        layers[i].pace = states[layers[i].state].speed ?? 1
        layers[i].out = pose(layers[i], states[layers[i].state].motion, layers[i].time, layers[i].pace)
        layers[i].before = layers[i].out
    }

    /// Switches state at once and keeps the difference in position and speed as a
    /// gap that decays, so an interruption at any moment stays smooth.
    private func enter(_ i: Int, _ state: Int) {
        let run = layers[i]
        let (left, next) = (doc.layers[i].states[run.state], doc.layers[i].states[state])
        let speed = next.speed ?? 1
        let m = next.motion < 0 ? nil : doc.motions[next.motion]
        let end = m?.duration ?? 0
        let goesOn = left.motion == next.motion && (speed == 0 || (left.speed ?? 1) != speed)
        layers[i].state = state
        if goesOn && (m?.loop == true || (run.time > 0 && run.time < end)) {
            layers[i].turn = next.fade > 0 ? abs(speed - run.pace) / next.fade : .infinity
            return
        }
        let time = goesOn ? (run.time > 0 ? end : 0) : speed < 0 ? end : 0
        let first = pose(run, next.motion, time, speed)
        let second = pose(run, next.motion, time + Self.tick * speed, speed)
        // What nobody could see has nothing to carry over: a line would leave a dot where it is about to be drawn, and a count would start from the last one.
        let blends = run.slots.map { slot in
            let (part, prop) = (doc.slots[slot].part, doc.slots[slot].prop)
            let unseen = (prop == Prop.start || prop == Prop.end || prop == Prop.number || prop == Prop.driven) && alpha[part] <= 0
            return next.fade > 0 && doc.slots[slot].snap != true && !unseen && !stills(next.motion, slot)
        }
        layers[i].gap = first.indices.map { k in
            guard blends[k] else { return 0 }
            let gap = run.out[k] - first[k]
            // After a full turn a part looks the way it did before, so there is nothing to turn back.
            return doc.slots[run.slots[k]].prop == 2 && abs(gap) > 270 ? gap - 360 * (gap / 360).rounded() : gap
        }
        layers[i].gapSpeed = first.indices.map { k in
            guard blends[k] else { return 0 }
            let was = run.out[k] - run.before[k] - leap(left.motion, run.slots[k], run.time - Self.tick * run.pace, run.time)
            let now = second[k] - first[k] - leap(next.motion, run.slots[k], time, time + Self.tick * speed)
            return (was - now) / Self.tick
        }
        layers[i].fadeRate = next.fade > 0 ? Self.fadeRate / next.fade : 0
        layers[i].fadeTime = 0
        layers[i].time = time
        layers[i].pace = speed
        layers[i].fresh = time == 0
    }

    /// How far a property was put somewhere else at once between two moments, by a key that holds or a loop that starts over. That isn't speed to carry on with.
    private func leap(_ motion: Int, _ slot: Int, _ before: Double, _ now: Double) -> Double {
        guard motion >= 0, let keys = doc.motions[motion].tracks.first(where: { $0.slot == slot })?.keys else { return 0 }
        let m = doc.motions[motion]
        let passed = { (t: Double) -> Double in
            m.loop ? ((now - t) / m.duration).rounded(.down) - ((before - t) / m.duration).rounded(.down) : (now >= t ? 1 : 0) - (before >= t ? 1 : 0)
        }
        var sum = m.loop ? passed(0) * (keys[0].v - keys[keys.count - 1].v) : 0
        for i in keys.indices.dropFirst() where keys[i].e?.isEmpty == true { sum += passed(keys[i].t) * (keys[i].v - keys[i - 1].v) }
        return sum
    }

    /// The events between two moments of a motion, counting each round of a loop.
    private func passed(_ motion: Int, _ before: Double, _ now: Double) -> [String] {
        guard motion >= 0, now > before, let events = doc.motions[motion].events else { return [] }
        let m = doc.motions[motion]
        return events.filter { rounds(m, now, $0.t) > rounds(m, before, $0.t) }.map(\.name)
    }

    /// How often a motion has passed a moment of its own, less one.
    private func rounds(_ m: Doc.Motion, _ time: Double, _ t: Double) -> Double {
        m.loop ? ((time - t + 1e-6) / m.duration).rounded(.down) : time >= t - 1e-6 ? 0 : -1
    }

    private func pose(_ run: LayerRun, _ motion: Int, _ time: Double, _ speed: Double = 1) -> [Double] {
        let m = motion < 0 ? nil : doc.motions[motion]
        let t = m?.loop == true ? time - m!.duration * (time / m!.duration).rounded(.down) : time
        return run.slots.map { slot in
            guard let track = m?.tracks.first(where: { $0.slot == slot }) else { return doc.slots[slot].isFactor ? 1 : 0 }
            return sample(track.keys, stills(motion, slot) ? (m!.loop || speed < 0 ? 0 : m!.duration) : t)
        }
    }

    /// Whether someone who asked for less motion should not see this property travel.
    private func stills(_ motion: Int, _ slot: Int) -> Bool {
        let m = motion < 0 ? nil : doc.motions[motion]
        if !reduced || m?.essential == true { return false }
        // One part of a loop can't stop while another goes on: a trail would run ahead without its plane.
        return m?.loop == true || travels(slot)
    }

    /// Whether a property is about where something is or what shape it has, rather than how it looks.
    private func travels(_ slot: Int) -> Bool {
        let prop = doc.slots[slot].prop
        return prop <= Prop.scaleY || (prop >= Prop.travel && !isTint(slot))
    }

    private func isTint(_ slot: Int) -> Bool {
        doc.slots[slot].prop >= Prop.morph + (doc.parts[doc.slots[slot].part].morphs?.count ?? 0)
    }

    private func combine() {
        for (i, slot) in doc.slots.enumerated() { values[i] = slot.isFactor ? 1 : 0 }
        let mix = { (slot: Int, value: Double) in
            if self.doc.slots[slot].isFactor { self.values[slot] *= value } else { self.values[slot] += value }
        }
        for run in layers { for (k, slot) in run.slots.enumerated() { mix(slot, run.out[k]) } }
        for i in share.indices { share[i] = 1 }
        for (i, slot) in doc.slots.enumerated() where slot.prop == Prop.driven { share[slot.part] = values[i] }
        for i in doc.order where doc.parts[i].parent >= 0 { share[i] *= share[doc.parts[i].parent] }
        for (i, drive) in doc.drives.enumerated() {
            // An amount is held back towards the low end of its range. A choice or a color isn't an amount.
            let through = drive.from != nil && !isTint(drive.slot) ? share[doc.slots[drive.slot].part] : 1
            mix(drive.slot, drive.to[0] + (drives[i].value - drive.to[0]) * through)
        }
        for (i, slot) in doc.slots.enumerated() { props[slot.part][slot.prop] = values[i] }
    }

    private func solve() {
        for i in doc.order {
            let part = doc.parts[i]
            let p = props[i]
            let up = part.parent < 0 ? Matrix() : world[part.parent]
            let (along, down, round) = part.route.map { follow($0, p[Prop.travel]) } ?? (0, 0, 0)
            let (aside, below) = part.turn.map { t in let (x, y) = turned(t); return (x * t.pivot, y * t.pivot) } ?? (0, 0)
            let (px, py) = up.apply(part.x + p[Prop.x] + along + aside, part.y + p[Prop.y] + down + below)
            var turn = ((part.rotate ?? 0) + p[Prop.rotate] + round) * .pi / 180
            if let jiggle = part.jiggle { turn += swing(i, jiggle, px, py, atan2(up.b, up.a), turn) }
            let (cosine, sine) = (cos(turn), sin(turn))
            world[i] = Matrix(
                a: (up.a * cosine + up.c * sine) * p[Prop.scaleX], b: (up.b * cosine + up.d * sine) * p[Prop.scaleX],
                c: (up.c * cosine - up.a * sine) * p[Prop.scaleY], d: (up.d * cosine - up.b * sine) * p[Prop.scaleY],
                tx: px, ty: py
            )
            alpha[i] = (part.parent < 0 ? 1 : alpha[part.parent]) * min(1, max(0, part.opacity + p[Prop.opacity]))
        }
        for limb in doc.limbs {
            let (sx, sy) = (world[limb.upper].tx, world[limb.upper].ty)
            let (ex, ey) = (world[limb.target].tx, world[limb.target].ty)
            let distance = hypot(ex - sx, ey - sy)
            let k = max(limb.bend == 0 ? 0 : 1, distance / (limb.lengths[0] + limb.lengths[1]))
            let (l1, l2) = (limb.lengths[0] * k, limb.lengths[1] * k)
            let reach = max(distance, abs(l1 - l2) + 1e-6)
            let cosine = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach)
            let first = atan2(ey - sy, ex - sx) - limb.bend * acos(min(1, max(-1, cosine)))
            let (kx, ky) = (sx + l1 * cos(first), sy + l1 * sin(first))
            world[limb.upper] = bone(sx, sy, first, limb.angles[0], k)
            world[limb.lower] = bone(kx, ky, atan2(ey - ky, ex - kx), limb.angles[1], k)
        }
    }

    /// Points a bone from its rest angle to `angle`, stretched `k` times along its own length.
    private func bone(_ x: Double, _ y: Double, _ angle: Double, _ rest: Double, _ k: Double) -> Matrix {
        let (ca, sa, cr, sr) = (cos(angle), sin(angle), cos(rest), sin(rest))
        return Matrix(a: ca * k * cr + sa * sr, b: sa * k * cr - ca * sr, c: ca * k * sr - sa * cr, d: sa * k * sr + ca * cr, tx: x, ty: y)
    }

    /// A damped pendulum hung from the part's pivot, pushed around by how the pivot moves.
    private func swing(_ i: Int, _ j: Doc.Jiggle, _ x: Double, _ y: Double, _ parentTurn: Double, _ ownTurn: Double) -> Double {
        var run = jiggles[i]!
        let step = atan2(sin(parentTurn - run.turn), cos(parentTurn - run.turn))
        let perTick = Self.tick * Self.tick
        // Put somewhere else rather than moved there, so nothing pulled at it on the way.
        if run.x.count == 2, hypot(x - run.x[1], y - run.y[1]) > max(doc.size[0], doc.size[1]) * Self.leap { (run.x, run.y) = ([], []) }
        if run.x.count == 2 {
            let ax = (x - 2 * run.x[1] + run.x[0]) / perTick
            let ay = (y - 2 * run.y[1] + run.y[0]) / perTick
            let direction = parentTurn + ownTurn + run.angle + j.angle
            let push = (ay * cos(direction) - ax * sin(direction)) / j.length + (step - run.turnStep) / perTick
            run.speed += (-j.stiffness * run.angle - j.damping * run.speed - j.amount * push) * Self.tick
            run.angle += run.speed * Self.tick
            run.x.removeFirst()
            run.y.removeFirst()
        }
        run.turnStep = run.x.isEmpty ? 0 : step
        run.turn = parentTurn
        run.x.append(x)
        run.y.append(y)
        jiggles[i] = run
        let limit = j.limit * .pi / 180
        return limit * tanh(run.angle / limit)
    }
}

func ease(_ e: [Double]?, _ u: Double) -> Double {
    guard let e else { return u }
    if e.isEmpty { return u < 1 ? 0 : 1 }
    if e.count == 2 {
        let response = { (t: Double) in 1 - exp(-e[1] * t) * (cos(e[0] * t) + (e[1] / e[0]) * sin(e[0] * t)) }
        return response(u) / response(1)
    }
    let bezier = { (a: Double, b: Double, s: Double) in 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s }
    var (lo, hi) = (0.0, 1.0)
    for _ in 0..<26 {
        let mid = (lo + hi) / 2
        if bezier(e[0], e[2], mid) < u { lo = mid } else { hi = mid }
    }
    return bezier(e[1], e[3], (lo + hi) / 2)
}

private func sample(_ keys: [ZaniDoc.Key], _ t: Double) -> Double {
    if t <= keys[0].t { return keys[0].v }
    for i in keys.indices.dropFirst() where t < keys[i].t {
        let (a, b) = (keys[i - 1], keys[i])
        return a.v + (b.v - a.v) * ease(b.e, (t - a.t) / (b.t - a.t))
    }
    return keys[keys.count - 1].v
}

/// Where a route has led to after a share `t` of the way: how far across, down, and round in degrees. Past an open end it goes straight on.
private func follow(_ route: ZaniDoc.Route, _ t: Double) -> (Double, Double, Double) {
    let points = route.points
    let last = points.count / 2 - 2
    let steps = (route.closed ? t - t.rounded(.down) : t) * Double(last + 1)
    let i = min(last, max(0, Int(steps.rounded(.down))))
    let u = steps - Double(i)
    let (x, y, nx, ny) = (points[i * 2], points[i * 2 + 1], points[i * 2 + 2], points[i * 2 + 3])
    let turn = route.turns.map { $0[i] + ($0[i + 1] - $0[i]) * min(1, max(0, u)) } ?? 0
    return (x + (nx - x) * u, y + (ny - y) * u, turn)
}

/// Adds the last side of a closed contour, which is otherwise only implied.
private func shut(_ pts: [Double]) -> [Double] {
    let (x, y, ex, ey) = (pts[0], pts[1], pts[pts.count - 2], pts[pts.count - 1])
    if hypot(ex - x, ey - y) < 0.01 { return pts }
    return pts + [ex + (x - ex) / 3, ey + (y - ey) / 3, ex + ((x - ex) * 2) / 3, ey + ((y - ey) * 2) / 3, x, y]
}

/// What is left of a contour, and how much of it was cut off before that.
typealias Cut = (pts: [Double], before: Double)

/// The stretch of some contours between two fractions of their whole length.
private func trim(_ contours: [[Double]], _ start: Double, _ end: Double) -> [Cut] {
    let chords = 16
    let pieces = contours.map { pts in
        stride(from: 0, to: pts.count - 2, by: 6).map { i -> (segment: [Double], marks: [Double]) in
            let p = Array(pts[i..<i + 8])
            var marks = [0.0]
            var (x, y) = (p[0], p[1])
            for k in 1...chords {
                let t = Double(k) / Double(chords), s = 1 - t
                let (a, b, c, d) = (s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t)
                let (nx, ny) = (a * p[0] + b * p[2] + c * p[4] + d * p[6], a * p[1] + b * p[3] + c * p[5] + d * p[7])
                marks.append(marks[k - 1] + hypot(nx - x, ny - y))
                (x, y) = (nx, ny)
            }
            return (p, marks)
        }
    }
    let total = pieces.joined().reduce(0) { $0 + $1.marks[chords] }
    let (from, to) = (start * total, end * total)
    var out: [Cut] = []
    var walked = 0.0
    for contour in pieces {
        let first = walked
        var open = false
        for (segment, marks) in contour {
            let place = { (length: Double) -> Double in
                guard let k = marks.indices.dropFirst().first(where: { marks[$0] >= length }) else { return 1 }
                let step = marks[k] - marks[k - 1]
                return (Double(k - 1) + (length - marks[k - 1]) / (step == 0 ? 1 : step)) / Double(chords)
            }
            let (a, b) = (max(0, from - walked), min(marks[chords], to - walked))
            let before = walked - first + a
            walked += marks[chords]
            if b - a < 1e-6 { continue }
            let (t0, t1) = (place(a), place(b))
            let cut = split(split(segment, t1).0, t0 / t1).1
            if open { out[out.count - 1].pts += cut.dropFirst(2) } else { out.append((cut, before)) }
            open = true
        }
    }
    return out
}

private func split(_ p: [Double], _ t: Double) -> ([Double], [Double]) {
    let mix = { (a: [Double], b: [Double]) in [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }
    let (a, b, c, d) = (Array(p[0..<2]), Array(p[2..<4]), Array(p[4..<6]), Array(p[6..<8]))
    let (ab, bc, cd) = (mix(a, b), mix(b, c), mix(c, d))
    let (abc, bcd) = (mix(ab, bc), mix(bc, cd))
    let mid = mix(abc, bcd)
    return (a + ab + abc + mid, mid + bcd + cd + d)
}

/// Two straight bones with the joint between them rounded off.
private func limbCurve(_ from: (Double, Double), _ joint: (Double, Double), _ to: (Double, Double)) -> [Double] {
    let mix = { (a: (Double, Double), b: (Double, Double), t: Double) in (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t) }
    let (a, b) = (mix(from, joint, 0.4), mix(joint, to, 0.6))
    let points = [
        from, mix(from, a, 1.0 / 3), mix(from, a, 2.0 / 3), a,
        mix(a, joint, 2.0 / 3), mix(b, joint, 2.0 / 3), b,
        mix(b, to, 1.0 / 3), mix(b, to, 2.0 / 3), to,
    ]
    return points.flatMap { [$0.0, $0.1] }
}
