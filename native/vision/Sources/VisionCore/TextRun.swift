import Foundation

/// The `text` loop: read a BGRA frame → Vision text → one JSON line `{"boxes":[…]}` per frame.
struct TextRun {
  let size: FrameSize
  let environment: CLIEnvironment
  let diagnostics: Diagnostics

  func run() -> ExitCode {
    let reader = FrameReader(source: environment.input, frameByteCount: size.pixelCount * 4)
    let factory = PixelBufferFactory(size: size)
    let finder = environment.makeTextFinder()
    do {
      while try reader.readFrame() {
        let frame = try reader.withFrame { try factory.make(from: $0) }
        try write(try finder.find(frame))
      }
    } catch {
      return report(error)
    }
    return .ok
  }

  private func write(_ boxes: [TextBox]) throws {
    let object: [String: Any] = ["boxes": boxes.map(\.json)]
    let data = try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
    let line = (String(data: data, encoding: .utf8) ?? "{\"boxes\":[]}") + "\n"
    try Array(line.utf8).withUnsafeBytes { try environment.output.write($0) }
  }

  private func report(_ error: Error) -> ExitCode {
    switch error {
    case FrameReadError.truncated(let expected, let received):
      diagnostics.error(
        code: "TRUNCATED_FRAME",
        message: "input ended inside a frame: got \(received) of \(expected) bytes")
      return .truncatedFrame
    case let failure as IOFailure:
      diagnostics.error(code: "IO_ERROR", message: failure.message)
      return .ioFailure
    default:
      diagnostics.error(code: "VISION_FAILED", message: String(describing: error))
      return .visionFailure
    }
  }
}
