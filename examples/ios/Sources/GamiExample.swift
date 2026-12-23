import MotionEngine
import SwiftUI

@main
struct GamiExample: App {
    // Generate the project with `xcodegen` in this folder.
    @State private var gami = MotionEnginePlayer(
        try! MotionEngineDoc(contentsOf: Bundle.main.url(forResource: "gami.compiled", withExtension: "json")!)
    )

    var body: some Scene {
        WindowGroup {
            MotionEngineView(gami)
                .frame(maxWidth: 400)
                .accessibilityLabel("Gami, a persimmon")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(red: 0.875, green: 0.933, blue: 0.902))
        }
    }
}
