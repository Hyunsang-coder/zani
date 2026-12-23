// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "MotionEngine",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "MotionEngine", targets: ["MotionEngine"])],
    targets: [
        .target(name: "MotionEngine", path: "swift/Sources/MotionEngine"),
        .testTarget(name: "MotionEngineTests", dependencies: ["MotionEngine"], path: "swift/Tests/MotionEngineTests", resources: [.copy("Fixtures")]),
    ]
)
