import SwiftUI

/// Plays an animation at the display's frame rate, scaled to fit, and lets
/// touches on its parts do what the file says.
public struct MotionEngineView: View {
    private let player: MotionEnginePlayer
    @State private var clock = Clock()
    @State private var pressed = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(_ player: MotionEnginePlayer) {
        self.player = player
    }

    public var body: some View {
        let size = CGSize(width: player.doc.size[0], height: player.doc.size[1])
        TimelineView(.animation) { timeline in
            Canvas { context, available in
                player.reduced = reduceMotion
                player.advance(by: clock.elapsed(at: timeline.date))
                context.scaleBy(x: available.width / size.width, y: available.height / size.height)
                context.withCGContext { player.draw(in: $0) }
            }
        }
        .aspectRatio(size.width / size.height, contentMode: .fit)
        .overlay {
            GeometryReader { box in
                // React as the finger lands. A tap gesture would wait for it to lift.
                Color.clear.contentShape(Rectangle()).gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { touch in
                            guard !pressed else { return }
                            pressed = true
                            let scale = size.width / box.size.width
                            player.tap(at: CGPoint(x: touch.location.x * scale, y: touch.location.y * scale))
                        }
                        .onEnded { _ in pressed = false }
                )
            }
        }
    }

    private final class Clock {
        private var last: Date?
        func elapsed(at now: Date) -> Double {
            defer { last = now }
            return last.map { max(0, now.timeIntervalSince($0)) } ?? 0
        }
    }
}
