import Foundation

@testable import VisionCore

/// In-memory `ByteSource` that hands out at most `chunk` bytes per read, like a real pipe.
final class MemorySource: ByteSource {
  private let bytes: [UInt8]
  private let chunk: Int
  private var offset = 0

  init(_ bytes: [UInt8], chunk: Int = 7) {
    self.bytes = bytes
    self.chunk = chunk
  }

  func read(into buffer: UnsafeMutableRawBufferPointer) throws -> Int {
    let count = min(buffer.count, chunk, bytes.count - offset)
    guard count > 0 else { return 0 }
    bytes[offset..<offset + count].withUnsafeBytes { src in
      buffer.baseAddress!.copyMemory(from: src.baseAddress!, byteCount: count)
    }
    offset += count
    return count
  }
}

/// In-memory `ByteSink` that records everything written.
final class MemorySink: ByteSink {
  var bytes: [UInt8] = []
  var failWith: (any Error)?

  func write(_ buffer: UnsafeRawBufferPointer) throws {
    if let failWith { throw failWith }
    bytes.append(contentsOf: buffer)
  }
}
