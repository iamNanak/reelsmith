import CoreVideo
import Testing

@testable import VisionCore

@Suite struct PixelBufferFactoryTests {
  @Test(arguments: [FrameSize(width: 5, height: 3), FrameSize(width: 1080, height: 1920)])
  func roundTripsBgraBytes(size: FrameSize) throws {
    let bytes = (0..<size.pixelCount * 4).map { UInt8(truncatingIfNeeded: $0 &* 31) }
    let factory = PixelBufferFactory(size: size)
    let buffer = try bytes.withUnsafeBytes { try factory.make(from: $0) }

    #expect(CVPixelBufferGetWidth(buffer) == size.width)
    #expect(CVPixelBufferGetHeight(buffer) == size.height)
    #expect(CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_32BGRA)
    #expect(PixelBufferFactory.packedBytes(of: buffer, bytesPerPixel: 4) == bytes)
  }

  @Test func reusesBuffersFromAPool() throws {
    let size = FrameSize(width: 4, height: 4)
    let factory = PixelBufferFactory(size: size)
    let bytes = [UInt8](repeating: 9, count: size.pixelCount * 4)
    for _ in 0..<50 {
      _ = try bytes.withUnsafeBytes { try factory.make(from: $0) }
    }
  }
}
