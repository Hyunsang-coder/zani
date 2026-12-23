import CoreGraphics
import Foundation

private let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

extension ZaniPlayer {
    /// Draws the current frame in canvas units, with y pointing down. Scale the context first to fit it somewhere.
    public func draw(in context: CGContext) {
        for (i, part) in doc.parts.enumerated() where part.paths != nil && alpha[i] > 0 {
            context.saveGState()
            defer { context.restoreGState() }
            context.setAlpha(alpha[i])
            for clip in part.clip ?? [] {
                context.addPath(path(clip))
                context.clip(using: doc.parts[clip].evenOdd == true ? .evenOdd : .winding)
            }
            let outline = path(i)
            let m = world[i]
            if let fill = part.fill { paint(fill, tints(i, of: "fill"), outline, part.evenOdd == true ? .evenOdd : .winding, m, in: context) }
            if let stroke = part.stroke {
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
