import CoreGraphics
import CoreText
import Foundation

private let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

extension ZaniPlayer {
    /// Draws the current frame in canvas units, with y pointing down. Scale the context first to fit it somewhere.
    public func draw(in context: CGContext) {
        for (i, part) in doc.parts.enumerated() where (part.paths != nil || part.text != nil) && alpha[i] > 0 {
            context.saveGState()
            defer { context.restoreGState() }
            context.setAlpha(alpha[i])
            for clip in part.clip ?? [] {
                context.addPath(path(clip))
                context.clip(using: doc.parts[clip].evenOdd == true ? .evenOdd : .winding)
            }
            let m = world[i]
            if let text = part.text {
                context.concatenate(CGAffineTransform(a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx, ty: m.ty))
                write(words(i), text, part.fill?.color?.mixed(with: tints(i, of: "fill")).cgColor, in: context)
                continue
            }
            let outline = path(i)
            if let fill = part.fill { paint(fill, tints(i, of: "fill"), outline, part.evenOdd == true ? .evenOdd : .winding, m, in: context) }
            // A width of 0 would still draw a hairline.
            if let stroke = part.stroke, strokeWidth(i) > 0 {
                context.setStrokeColor(stroke.color.mixed(with: tints(i, of: "stroke")).cgColor)
                context.setLineWidth(strokeWidth(i))
                context.setLineCap(stroke.cap == "round" ? .round : .butt)
                context.setLineJoin(stroke.join == "round" ? .round : .miter)
                let (dash, cut) = (dash(i).map { CGFloat($0) }, trimmed(i))
                if dash.isEmpty || cut == nil {
                    context.addPath(cut.map { path($0.map { ($0.pts, false) }) } ?? outline)
                    context.setLineDash(phase: 0, lengths: dash)
                    context.strokePath()
                } else {
                    // Dashes stay where they are on the whole line, however much of its start is missing.
                    for piece in cut! {
                        context.addPath(path([(piece.pts, false)]))
                        context.setLineDash(phase: piece.before, lengths: dash)
                        context.strokePath()
                    }
                }
            }
        }
    }

    private func write(_ words: String, _ text: ZaniDoc.Text, _ color: CGColor?, in context: CGContext) {
        let font = text.typeface
        let line = { (words: String) in
            CTLineCreateWithAttributedString(NSAttributedString(string: words, attributes: [
                NSAttributedString.Key(kCTFontAttributeName as String): font,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): color as Any,
            ]))
        }
        let measure = { (words: String) in CTLineGetTypographicBounds(line(words), nil, nil, nil) }
        var (rows, scale) = ([words], text.size / ZaniDoc.Text.set)
        if let room = text.width.map({ $0 / scale }), case let full = measure(words), full > room {
            var widest = full
            if let lines = text.lines { (rows, widest) = wrap(words, room: room, lines: lines, measure: measure) }
            scale *= min(1, room / widest)
        }
        context.translateBy(x: text.at[0], y: text.at[1])
        // Core Text writes with y pointing up.
        context.scaleBy(x: scale, y: -scale)
        context.textMatrix = .identity
        let above = Double(rows.count - 1) * (text.valign == "top" ? 0 : text.valign == "bottom" ? 1 : 0.5)
        for (k, row) in rows.enumerated() {
            let down = (Double(k) - above) * 1.25 * ZaniDoc.Text.set
            context.textPosition = CGPoint(x: -measure(row) * (text.align == "left" ? 0 : text.align == "right" ? 1 : 0.5), y: -CTFontGetCapHeight(font) / 2 - down)
            CTLineDraw(line(row), context)
        }
    }

    func path(_ i: Int) -> CGPath {
        path(outline(i).enumerated().map { ($1, doc.parts[i].paths![$0].closed) })
    }

    private func path(_ contours: [(pts: [Double], closed: Bool)]) -> CGPath {
        let path = CGMutablePath()
        for (p, closed) in contours {
            path.move(to: CGPoint(x: p[0], y: p[1]))
            for k in stride(from: 2, to: p.count, by: 6) {
                path.addCurve(
                    to: CGPoint(x: p[k + 4], y: p[k + 5]),
                    control1: CGPoint(x: p[k], y: p[k + 1]), control2: CGPoint(x: p[k + 2], y: p[k + 3])
                )
            }
            if closed { path.closeSubpath() }
        }
        return path
    }

    private func paint(
        _ fill: ZaniDoc.Paint, _ tints: [(color: ZaniDoc.RGBA, weight: Double)], _ outline: CGPath, _ rule: CGPathFillRule,
        _ m: Matrix, in context: CGContext
    ) {
        context.addPath(outline)
        if let color = fill.color {
            context.setFillColor(color.mixed(with: tints).cgColor)
            context.fillPath(using: rule)
            return
        }
        let stops = fill.stops ?? []
        guard let gradient = CGGradient(
            colorsSpace: sRGB, colors: stops.map { $0.color.mixed(with: tints).cgColor } as CFArray, locations: stops.map { CGFloat($0.at) }
        ) else { return }
        context.saveGState()
        context.clip(using: rule)
        // The path is already placed. This transform only carries the gradient along with the part.
        context.concatenate(CGAffineTransform(a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx, ty: m.ty))
        let beyond: CGGradientDrawingOptions = [.drawsBeforeStartLocation, .drawsAfterEndLocation]
        if let linear = fill.linear {
            context.drawLinearGradient(
                gradient, start: CGPoint(x: linear.from[0], y: linear.from[1]), end: CGPoint(x: linear.to[0], y: linear.to[1]), options: beyond
            )
        } else if let radial = fill.radial {
            let center = CGPoint(x: radial.center[0], y: radial.center[1])
            context.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center, endRadius: radial.radius, options: beyond)
        }
        context.restoreGState()
    }
}

extension ZaniDoc.Text {
    /// Text is set at one size and scaled from there, so that it comes out the same whatever the units of the canvas are.
    static let set = 100.0

    var typeface: CTFont {
        // What Core Text calls the weights from 100 to 900.
        let weights = [-0.8, -0.6, -0.4, 0, 0.23, 0.3, 0.4, 0.56, 0.62]
        let place = Swift.min(8, Swift.max(0, weight / 100 - 1))
        let (low, high) = (weights[Int(place)], weights[Swift.min(8, Int(place) + 1)])
        let traits = [kCTFontWeightTrait: low + (high - low) * (place - place.rounded(.down))]
        if let font {
            let own = CTFontDescriptorCreateWithAttributes([kCTFontFamilyNameAttribute: font, kCTFontTraitsAttribute: traits] as CFDictionary)
            let found = CTFontCreateWithFontDescriptor(own, Self.set, nil)
            if CTFontCopyFamilyName(found) as String == font { return found }
        }
        let system = CTFontCopyFontDescriptor(CTFontCreateUIFontForLanguage(.system, Self.set, nil)!)
        return CTFontCreateWithFontDescriptor(CTFontDescriptorCreateCopyWithAttributes(system, [kCTFontTraitsAttribute: traits] as CFDictionary), Self.set, nil)
    }
}

extension ZaniDoc.RGBA {
    /// Moves a color part of the way to others, channel by channel.
    func mixed(with tints: [(color: Self, weight: Double)]) -> Self {
        let channel = { (of: (Self) -> Double) in
            min(1, max(0, tints.reduce(of(self)) { $0 + (of($1.color) - of(self)) * $1.weight }))
        }
        return Self(r: channel { $0.r }, g: channel { $0.g }, b: channel { $0.b }, a: channel { $0.a })
    }

    var cgColor: CGColor { CGColor(colorSpace: sRGB, components: [r, g, b, a])! }
}
