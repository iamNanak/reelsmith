import Foundation

/// The `segment` loop: read a BGRA frame → Vision mask → scale → (smooth) → write gray8.
/// Exactly one mask frame is written per input frame, in order.
struct SegmentRun {
  let options: SegmentOptions
  let environment: CLIEnvironment
  let diagnostics: Diagnostics

  func run() -> ExitCode {
    diagnostics.start(options)
    let reader = FrameReader(source: environment.input, frameByteCount: options.inSize.pixelCount * 4)
    let writer = MaskWriter(sink: environment.output, outSize: options.outSize)
    do {
      try loop(reader: reader, writer: writer)
    } catch {
      return report(error)
    }
    diagnostics.finish(frames: writer.framesWritten)
    return .ok
  }

  private func loop(reader: FrameReader, writer: MaskWriter) throws {
    let factory = PixelBufferFactory(size: options.inSize)
    let segmenter = environment.makeSegmenter(options.quality)
    let scaler = MaskScaler(outSize: options.outSize)
    let smoother = options.ema.map { TemporalSmoother(alpha: $0) }
    while try reader.readFrame() {
      let frame = try reader.withFrame { try factory.make(from: $0) }
      let mask = scaler.scale(try segmenter.segment(frame))
      try writer.write(smoother?.smooth(mask) ?? mask)
      diagnostics.frameDone(writer.framesWritten)
    }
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
    case let failure as SegmentationError:
      diagnostics.error(code: "VISION_FAILED", message: failure.message)
      return .visionFailure
    case let failure as PixelBufferError:
      diagnostics.error(code: "VISION_FAILED", message: failure.message)
      return .visionFailure
    default:
      diagnostics.error(code: "VISION_FAILED", message: String(describing: error))
      return .visionFailure
    }
  }
}
