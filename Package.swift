// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "Limber",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "Limber", targets: ["Limber"])],
    targets: [
        .target(name: "Limber", path: "swift/Sources/Limber"),
        .testTarget(name: "LimberTests", dependencies: ["Limber"], path: "swift/Tests/LimberTests", resources: [.copy("Fixtures")]),
    ]
)
