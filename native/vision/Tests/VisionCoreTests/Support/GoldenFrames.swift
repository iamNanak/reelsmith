import Foundation

/// Extracts single BGRA frames from the gitignored golden clips with ffmpeg, at test time.
enum GoldenFrames {
  static let repoRoot = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()  // Support
    .deletingLastPathComponent()  // VisionCoreTests
    .deletingLastPathComponent()  // Tests
    .deletingLastPathComponent()  // vision
    .deletingLastPathComponent()  // native
    .deletingLastPathComponent()  // repo root

  static let ffmpeg: String? = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"]
    .first { FileManager.default.isExecutableFile(atPath: $0) }

  static func clip(_ id: String) -> URL? {
    let dir = repoRoot.appendingPathComponent("tests/golden/clips/\(id)")
    let names = (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []
    return names.first { $0.hasPrefix("clip.") }.map { dir.appendingPathComponent($0) }
  }

  static var available: Bool { ffmpeg != nil && clip("talking-head-01") != nil }

  /// One frame at `seconds`, cover-cropped to `size`, as packed BGRA bytes.
  static func frame(clip id: String, at seconds: Double, size: (Int, Int)) throws -> [UInt8] {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: ffmpeg!)
    let (w, h) = size
    process.arguments = [
      "-v", "error", "-ss", String(seconds), "-i", clip(id)!.path, "-frames:v", "1",
      "-vf", "scale=\(w):\(h):force_original_aspect_ratio=increase,crop=\(w):\(h)",
      "-pix_fmt", "bgra", "-f", "rawvideo", "-",
    ]
    let pipe = Pipe()
    process.standardOutput = pipe
    try process.run()
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    return [UInt8](data)
  }
}
