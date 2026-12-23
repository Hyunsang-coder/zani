// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "Zani",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "Zani", targets: ["Zani"])],
    targets: [
        .target(name: "Zani", path: "swift/Sources/Zani"),
        .testTarget(name: "ZaniTests", dependencies: ["Zani"], path: "swift/Tests/ZaniTests", resources: [.copy("Fixtures")]),
    ]
)
