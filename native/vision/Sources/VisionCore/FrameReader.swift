import Foundation

public enum FrameReadError: Error, Equatable, Sendable {
  /// Input ended part-way through a frame.
  case truncated(expected: Int, received: Int)
}

/// Reads fixed-size frames from a byte stream into one reusable buffer.
///
/// A pipe returns data in arbitrary chunks, so one frame may take many reads. Input that ends
/// exactly on a frame boundary is a clean end; input that ends inside a frame is an error,
/// because it means the producer (ffmpeg) died or the size flags are wrong.
public final class FrameReader {
  private let source: ByteSource
  private var buffer: [UInt8]
  public private(set) var framesRead = 0

  public init(source: ByteSource, frameByteCount: Int) {
    self.source = source
    self.buffer = [UInt8](repeating: 0, count: frameByteCount)
  }

  public var frameByteCount: Int { buffer.count }

  /// Fills the buffer with the next frame. Returns false at a clean end of input.
  public func readFrame() throws -> Bool {
    let filled = try fill()
    if filled == 0 { return false }
    if filled < buffer.count {
      throw FrameReadError.truncated(expected: buffer.count, received: filled)
    }
    framesRead += 1
    return true
  }

  /// Gives read-only access to the most recent frame.
  public func withFrame<T>(_ body: (UnsafeRawBufferPointer) throws -> T) rethrows -> T {
    try buffer.withUnsafeBytes(body)
  }

  private func fill() throws -> Int {
    let count = buffer.count
    let source = self.source
    return try buffer.withUnsafeMutableBytes { raw in
      var filled = 0
      while filled < count {
        let n = try source.read(into: UnsafeMutableRawBufferPointer(rebasing: raw[filled...]))
        if n == 0 { break }
        filled += n
      }
      return filled
    }
  }
}
