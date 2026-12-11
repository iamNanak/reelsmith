import CoreVideo
import Foundation
import Testing

@testable import VisionCore

/// Returns a fixed mask (or throws) instead of calling Vision.
final class FakeSegmenter: Segmenting {
  var fail = false
  var calls = 0
  func segment(_ frame: CVPixelBuffer) throws -> MaskImage {
    calls += 1
    if fail { throw SegmentationError(message: "boom") }
    return MaskImage(width: 2, height: 2, pixels: [0, 255, 255, 0])
  }
}

/// Returns one fixed box per frame instead of calling Vision.
final class FakeTextFinder: TextFinding {
  var calls = 0
  func find(_ frame: CVPixelBuffer) throws -> [TextBox] {
    calls += 1
    return [TextBox(x: 0.1, y: 0.58, width: 0.5, height: 0.04, text: "hi", confidence: 1)]
  }
}

final class Harness {
  let output = MemorySink()
  let segmenter = FakeSegmenter()
  let finder = FakeTextFinder()
  var stderr: [String] = []
  var os = OperatingSystemVersion(majorVersion: 27, minorVersion: 2, patchVersion: 1)

  func run(_ args: [String], input: [UInt8] = []) -> ExitCode {
    let env = CLIEnvironment(
      input: MemorySource(input, chunk: 1000), output: output,
      writeError: { self.stderr.append($0) }, clock: { 0 }, os: os,
      makeSegmenter: { _ in self.segmenter }, makeTextFinder: { self.finder })
    return CLI.run(arguments: args, environment: env)
  }

  var events: [[String: Any]] {
    stderr.map { try! JSONSerialization.jsonObject(with: Data($0.utf8)) as! [String: Any] }
  }
}

@Suite struct CLITests {
  private let segment = ["segment", "--in-size", "4x2", "--out-size", "2x2", "--quality", "fast"]
  private let frameBytes = 4 * 2 * 4

  @Test func versionPrintsJson() throws {
    let harness = Harness()
    #expect(harness.run(["version"]) == .ok)
    let object = try JSONSerialization.jsonObject(with: Data(harness.output.bytes)) as! [String: String]
    #expect(object == ["name": "reelsmith-vision", "version": VersionInfo.version, "macos": "27.2.1"])
  }

  @Test func textWritesOneJsonLinePerFrame() throws {
    let harness = Harness()
    let frames = [UInt8](repeating: 0, count: 2 * 2 * 4 * 2)
    #expect(harness.run(["text", "--in-size", "2x2"], input: frames) == .ok)
    let lines = String(decoding: harness.output.bytes, as: UTF8.self).split(separator: "\n")
    #expect(lines.count == 2)
    #expect(harness.finder.calls == 2)
    let first = try JSONSerialization.jsonObject(with: Data(lines[0].utf8)) as! [String: Any]
    let box = (first["boxes"] as! [[String: Any]])[0]
    #expect(box["text"] as? String == "hi")
    #expect((box["y"] as? NSNumber)?.doubleValue == 0.58)
  }

  @Test func textReportsATruncatedFrame() {
    let harness = Harness()
    #expect(harness.run(["text", "--in-size", "2x2"], input: [1, 2, 3]) == .truncatedFrame)
  }

  @Test func badArgumentsExitTwo() {
    let harness = Harness()
    #expect(harness.run(["segment", "--quality", "best"]) == .badArguments)
    #expect(harness.run([]).rawValue == 2)
    #expect(harness.events.first?["code"] as? String == "BAD_ARGS")
  }

  @Test func oldMacOSExitsThree() {
    let harness = Harness()
    harness.os = OperatingSystemVersion(majorVersion: 11, minorVersion: 7, patchVersion: 0)
    #expect(harness.run(segment).rawValue == 3)
    #expect(harness.events.first?["code"] as? String == "UNSUPPORTED_OS")
  }

  @Test func oneMaskPerFrame() {
    let harness = Harness()
    let code = harness.run(segment, input: [UInt8](repeating: 1, count: frameBytes * 3))
    #expect(code == .ok)
    #expect(harness.output.bytes == [0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0])
    #expect(harness.events.first?["event"] as? String == "start")
    #expect(harness.events.last?["done"] as? Bool == true)
    #expect(harness.events.last?["frames"] as? Int == 3)
  }

  @Test func truncatedFrameExitsFourAfterWritingWholeFrames() {
    let harness = Harness()
    let code = harness.run(segment, input: [UInt8](repeating: 1, count: frameBytes * 2 + 5))
    #expect(code.rawValue == 4)
    #expect(harness.output.bytes.count == 8)
    #expect(harness.events.last?["code"] as? String == "TRUNCATED_FRAME")
  }

  @Test func visionFailureExitsFive() {
    let harness = Harness()
    harness.segmenter.fail = true
    #expect(harness.run(segment, input: [UInt8](repeating: 1, count: frameBytes)).rawValue == 5)
    #expect(harness.events.last?["code"] as? String == "VISION_FAILED")
  }

  @Test func closedOutputExitsOne() {
    let harness = Harness()
    harness.output.failWith = IOFailure(operation: "write", code: EPIPE)
    #expect(harness.run(segment, input: [UInt8](repeating: 1, count: frameBytes)).rawValue == 1)
    #expect(harness.events.last?["code"] as? String == "IO_ERROR")
  }

  @Test func emptyInputIsZeroFramesAndOk() {
    let harness = Harness()
    #expect(harness.run(segment) == .ok)
    #expect(harness.output.bytes.isEmpty)
    #expect(harness.segmenter.calls == 0)
  }
}
