/// Optional extra flicker damping (`--ema α`): each output pixel is
/// `α * new + (1 - α) * previous output`. Smaller α is steadier but lags fast movement,
/// so the mask trails a moving hand by a few frames.
public final class TemporalSmoother {
  private let alpha: Float
  private var previous: [Float] = []

  public init(alpha: Double) {
    precondition(alpha > 0 && alpha <= 1, "alpha must be in (0, 1]")
    self.alpha = Float(alpha)
  }

  public func smooth(_ mask: MaskImage) -> MaskImage {
    if previous.count != mask.pixels.count {
      previous = mask.pixels.map(Float.init)
      return mask
    }
    var out = mask
    for index in previous.indices {
      let value = alpha * Float(mask.pixels[index]) + (1 - alpha) * previous[index]
      previous[index] = value
      out.pixels[index] = UInt8(min(max(value.rounded(), 0), 255))
    }
    return out
  }
}
