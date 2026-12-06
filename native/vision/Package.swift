// swift-tools-version:6.0
import PackageDescription

let package = Package(
  name: "reelsmith-vision",
  platforms: [.macOS(.v12)],
  products: [
    .executable(name: "reelsmith-vision", targets: ["reelsmith-vision"])
  ],
  targets: [
    .target(name: "VisionCore"),
    .executableTarget(name: "reelsmith-vision", dependencies: ["VisionCore"]),
    .testTarget(name: "VisionCoreTests", dependencies: ["VisionCore"]),
  ]
)
