import Testing

@testable import VisionCore

@Suite struct MaskScalerTests {
  @Test func scalesToTheRequestedSize() {
    let mask = MaskImage(width: 4, height: 2, pixels: [0, 0, 255, 255, 0, 0, 255, 255])
    let scaled = MaskScaler(outSize: FrameSize(width: 8, height: 16)).scale(mask)
    #expect(scaled.width == 8)
    #expect(scaled.height == 16)
    #expect(scaled.pixels.count == 128)
  }

  @Test func neverRingsPastAnEdge() {
    // A hard step must stay exactly 0 on the background side and 255 on the person side:
    // any overshoot here would show as a halo around the speaker.
    let mask = MaskImage(width: 4, height: 2, pixels: [0, 0, 255, 255, 0, 0, 255, 255])
    let scaled = MaskScaler(outSize: FrameSize(width: 8, height: 16)).scale(mask)
    for row in 0..<16 {
      let line = Array(scaled.pixels[row * 8..<row * 8 + 8])
      #expect(line[0...2].allSatisfy { $0 == 0 }, "row \(row): \(line)")
      #expect(line[5...7].allSatisfy { $0 == 255 }, "row \(row): \(line)")
      #expect(line == line.sorted(), "row \(row) is not monotonic: \(line)")
    }
  }

  @Test func keepsFullRangeAndFlatAreas() {
    let full = MaskImage(width: 3, height: 3, pixels: [UInt8](repeating: 255, count: 9))
    let scaled = MaskScaler(outSize: FrameSize(width: 30, height: 50)).scale(full)
    #expect(scaled.pixels.allSatisfy { $0 == 255 })
    let empty = MaskImage.empty(width: 3, height: 3)
    #expect(MaskScaler(outSize: FrameSize(width: 7, height: 5)).scale(empty).pixels.allSatisfy { $0 == 0 })
  }

  @Test func sameSizeIsACopy() {
    let mask = MaskImage(width: 2, height: 2, pixels: [1, 2, 3, 4])
    #expect(MaskScaler(outSize: FrameSize(width: 2, height: 2)).scale(mask) == mask)
  }

  @Test func downscalesPreservingCoverage() {
    var pixels = [UInt8](repeating: 0, count: 100 * 100)
    for y in 0..<100 { for x in 0..<50 { pixels[y * 100 + x] = 255 } }
    let scaled = MaskScaler(outSize: FrameSize(width: 10, height: 10))
      .scale(MaskImage(width: 100, height: 100, pixels: pixels))
    #expect(abs(scaled.coverage - 0.5) < 0.05)
  }

  @Test func oneByOneSourceFillsTheOutput() {
    let scaled = MaskScaler(outSize: FrameSize(width: 3, height: 2))
      .scale(MaskImage(width: 1, height: 1, pixels: [200]))
    #expect(scaled.pixels == [200, 200, 200, 200, 200, 200])
  }
}
