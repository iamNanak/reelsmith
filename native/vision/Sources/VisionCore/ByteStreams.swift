import Foundation

/// Something bytes can be read from (stdin in production, memory in tests).
public protocol ByteSource: AnyObject {
  /// Reads up to `buffer.count` bytes. Returns 0 only at end of input.
  func read(into buffer: UnsafeMutableRawBufferPointer) throws -> Int
}

/// Something bytes can be written to (stdout in production, memory in tests).
public protocol ByteSink: AnyObject {
  /// Writes every byte of `buffer` or throws.
  func write(_ buffer: UnsafeRawBufferPointer) throws
}

public struct IOFailure: Error, Equatable, Sendable {
  public let operation: String
  public let code: Int32

  public var message: String { "\(operation) failed: \(String(cString: strerror(code)))" }
}

/// A raw POSIX file descriptor, e.g. 0 (stdin) or 1 (stdout). Retries on EINTR.
public final class FileDescriptorStream: ByteSource, ByteSink {
  private let fd: Int32

  public init(fd: Int32) { self.fd = fd }

  public func read(into buffer: UnsafeMutableRawBufferPointer) throws -> Int {
    while true {
      let n = Darwin.read(fd, buffer.baseAddress, buffer.count)
      if n >= 0 { return n }
      if errno != EINTR { throw IOFailure(operation: "read", code: errno) }
    }
  }

  public func write(_ buffer: UnsafeRawBufferPointer) throws {
    var offset = 0
    while offset < buffer.count {
      let n = Darwin.write(fd, buffer.baseAddress! + offset, buffer.count - offset)
      if n > 0 {
        offset += n
      } else if n < 0 && errno != EINTR {
        throw IOFailure(operation: "write", code: errno)
      }
    }
  }
}
