import CoreVideo

public struct PixelBufferError: Error, Equatable, Sendable {
  public let status: Int32
  public var message: String { "could not create a pixel buffer (CoreVideo status \(status))" }
}

/// Turns tightly packed BGRA bytes into `CVPixelBuffer`s that Vision can read.
///
/// CoreVideo may pad each row (bytesPerRow > width * 4) for alignment, so rows are copied one
/// by one. Buffers come from a pool so a long clip doesn't allocate a new 8 MB buffer per frame.
public final class PixelBufferFactory {
  private let size: FrameSize
  private var pool: CVPixelBufferPool?

  public init(size: FrameSize) {
    self.size = size
    let attributes: [CFString: Any] = [
      kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey: size.width,
      kCVPixelBufferHeightKey: size.height,
      kCVPixelBufferIOSurfacePropertiesKey: [:] as [CFString: Any],
    ]
    CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &pool)
  }

  public func make(from bytes: UnsafeRawBufferPointer) throws -> CVPixelBuffer {
    precondition(bytes.count == size.pixelCount * 4, "frame byte count does not match size")
    let buffer = try allocate()
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    let dst = CVPixelBufferGetBaseAddress(buffer)!
    let dstStride = CVPixelBufferGetBytesPerRow(buffer)
    let rowBytes = size.width * 4
    for row in 0..<size.height {
      (dst + row * dstStride).copyMemory(from: bytes.baseAddress! + row * rowBytes, byteCount: rowBytes)
    }
    return buffer
  }

  private func allocate() throws -> CVPixelBuffer {
    var buffer: CVPixelBuffer?
    let status: CVReturn
    if let pool {
      status = CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
    } else {
      status = CVPixelBufferCreate(
        nil, size.width, size.height, kCVPixelFormatType_32BGRA, nil, &buffer)
    }
    guard status == kCVReturnSuccess, let buffer else { throw PixelBufferError(status: status) }
    return buffer
  }

  /// Copies a pixel buffer's rows into one packed array (row padding removed).
  public static func packedBytes(of buffer: CVPixelBuffer, bytesPerPixel: Int) -> [UInt8] {
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    let width = CVPixelBufferGetWidth(buffer)
    let height = CVPixelBufferGetHeight(buffer)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    let base = CVPixelBufferGetBaseAddress(buffer)!.assumingMemoryBound(to: UInt8.self)
    let rowBytes = width * bytesPerPixel
    var out = [UInt8](repeating: 0, count: rowBytes * height)
    out.withUnsafeMutableBytes { dst in
      for row in 0..<height {
        (dst.baseAddress! + row * rowBytes).copyMemory(from: base + row * stride, byteCount: rowBytes)
      }
    }
    return out
  }
}
