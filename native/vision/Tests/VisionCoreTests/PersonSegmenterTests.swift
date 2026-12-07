import Foundation
import Testing

@testable import VisionCore

/// Real Vision runs hang on GitHub's virtual Macs, so CI sets REELSMITH_SKIP_VISION.
private let realVisionAllowed = ProcessInfo.processInfo.environment["REELSMITH_SKIP_VISION"] == nil

@Suite struct PersonSegmenterTests {
  private let size = FrameSize(width: 540, height: 960)

  private func mask(for bytes: [UInt8], quality: SegmentQuality) throws -> MaskImage {
    let buffer = try bytes.withUnsafeBytes { try PixelBufferFactory(size: size).make(from: $0) }
    return try PersonSegmenter(quality: quality).segment(buffer)
  }

  @Test(.enabled(if: realVisionAllowed, "REELSMITH_SKIP_VISION is set"),
        .enabled(if: GoldenFrames.available, "needs ffmpeg and the golden clips"),
        arguments: SegmentQuality.allCases)
  func findsThePersonInATalkingHead(quality: SegmentQuality) throws {
    let frame = try GoldenFrames.frame(clip: "talking-head-01", at: 2, size: (540, 960))
    #expect(frame.count == size.pixelCount * 4)
    let mask = try mask(for: frame, quality: quality)
    #expect(mask.width > 0 && mask.height > 0)
    #expect(mask.pixels.count == mask.width * mask.height)
    #expect(mask.coverage > 0.1, "coverage was \(mask.coverage)")
  }

  @Test(.enabled(if: realVisionAllowed, "REELSMITH_SKIP_VISION is set"),
        arguments: SegmentQuality.allCases)
  func flatGrayFrameIsNearlyEmpty(quality: SegmentQuality) throws {
    let gray = [UInt8](repeating: 128, count: size.pixelCount * 4)
    let mask = try mask(for: gray, quality: quality)
    #expect(mask.coverage < 0.02, "coverage was \(mask.coverage)")
  }

  @Test func coverageIsMeanOverFullScale() {
    let mask = MaskImage(width: 2, height: 2, pixels: [255, 255, 0, 0])
    #expect(mask.coverage == 0.5)
    #expect(MaskImage.empty(width: 3, height: 2).pixels == [0, 0, 0, 0, 0, 0])
  }
}
