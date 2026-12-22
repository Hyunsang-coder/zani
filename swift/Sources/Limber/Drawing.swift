import CoreGraphics
import Foundation

private let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

extension LimberPlayer {
    /// Draws the current frame in canvas units, with y pointing down. Scale the context first to fit it somewhere.
    public func draw(in context: CGContext) {
        for (i, part) in doc.parts.enumerated() where part.paths != nil && alpha[i] > 0 {
            context.saveGState()
            defer { context.restoreGState() }
            context.setAlpha(alpha[i])
            if let clip = part.clip {
                context.addPath(path(clip))
                context.clip(using: doc.parts[clip].evenOdd == true ? .evenOdd : .winding)
            }
            let outline = path(i)
            let m = world[i]
            if let fill = part.fill { paint(fill, outline, part.evenOdd == true ? .evenOdd : .winding, m, in: context) }
            if let stroke = part.stroke {
                context.addPath(outline)
                context.setStrokeColor(stroke.color.cgColor)
                context.setLineWidth(stroke.width * abs(m.a * m.d - m.b * m.c).squareRoot())
                context.setLineCap(stroke.cap == "round" ? .round : .butt)
                context.setLineJoin(stroke.join == "round" ? .round : .miter)
                context.strokePath()
            }
        }
    }

    func path(_ i: Int) -> CGPath {
        let path = CGMutablePath()
        for (c, p) in outline(i).enumerated() {
            path.move(to: CGPoint(x: p[0], y: p[1]))
            for k in stride(from: 2, to: p.count, by: 6) {
                path.addCurve(
                    to: CGPoint(x: p[k + 4], y: p[k + 5]),
                    control1: CGPoint(x: p[k], y: p[k + 1]), control2: CGPoint(x: p[k + 2], y: p[k + 3])
                )
            }
            if doc.parts[i].paths![c].closed { path.closeSubpath() }
        }
        return path
    }

    private func paint(_ fill: LimberDoc.Paint, _ outline: CGPath, _ rule: CGPathFillRule, _ m: Matrix, in context: CGContext) {
        context.addPath(outline)
        if let color = fill.color {
            context.setFillColor(color.cgColor)
            context.fillPath(using: rule)
            return
        }
        let stops = fill.stops ?? []
        guard let gradient = CGGradient(
            colorsSpace: sRGB, colors: stops.map(\.color.cgColor) as CFArray, locations: stops.map { CGFloat($0.at) }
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

extension LimberDoc.RGBA {
    var cgColor: CGColor { CGColor(colorSpace: sRGB, components: [r, g, b, a])! }
}
