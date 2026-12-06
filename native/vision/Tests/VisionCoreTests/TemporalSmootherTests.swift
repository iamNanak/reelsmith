import Testing

@testable import VisionCore

@Suite struct TemporalSmootherTests {
  private func mask(_ value: UInt8) -> MaskImage {
    MaskImage(width: 2, height: 1, pixels: [value, value])
  }

  @Test func firstFramePassesThrough() {
    let smoother = TemporalSmoother(alpha: 0.5)
    #expect(smoother.smooth(mask(200)) == mask(200))
  }

  @Test func blendsWithThePreviousOutput() {
    let smoother = TemporalSmoother(alpha: 0.5)
    _ = smoother.smooth(mask(200))
    #expect(smoother.smooth(mask(0)) == mask(100))
    #expect(smoother.smooth(mask(0)) == mask(50))
  }

  @Test func alphaOneIsNoSmoothing() {
    let smoother = TemporalSmoother(alpha: 1)
    _ = smoother.smooth(mask(200))
    #expect(smoother.smooth(mask(3)) == mask(3))
  }

  @Test func settlesOnASteadyInput() {
    let smoother = TemporalSmoother(alpha: 0.3)
    _ = smoother.smooth(mask(0))
    var last = mask(0)
    for _ in 0..<40 { last = smoother.smooth(mask(255)) }
    #expect(last == mask(255))
  }
}
