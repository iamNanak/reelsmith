/// Writes masks to stdout as raw gray8 frames: exactly outW * outH bytes each, no header.
public final class MaskWriter {
  private let sink: ByteSink
  private let outSize: FrameSize
  public private(set) var framesWritten = 0

  public init(sink: ByteSink, outSize: FrameSize) {
    self.sink = sink
    self.outSize = outSize
  }

  public func write(_ mask: MaskImage) throws {
    precondition(mask.width == outSize.width && mask.height == outSize.height, "mask is not out-size")
    try mask.pixels.withUnsafeBytes { try sink.write($0) }
    framesWritten += 1
  }
}
