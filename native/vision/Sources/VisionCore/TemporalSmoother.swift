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
    var out = [UInt8](repeating: 0, count: mask.pixels.count)
    let alpha = self.alpha
    // Raw buffers: per-element array access in a class costs bounds and exclusivity checks,
    // which made this loop slower than Vision itself at 1080×1920.
    mask.pixels.withUnsafeBufferPointer { new in
      previous.withUnsafeMutableBufferPointer { prev in
        out.withUnsafeMutableBufferPointer { dst in
          for index in 0..<new.count {
            let value = alpha * Float(new[index]) + (1 - alpha) * prev[index]
            prev[index] = value
            dst[index] = UInt8(min(max(value.rounded(), 0), 255))
          }
        }
      }
    }
    return MaskImage(width: mask.width, height: mask.height, pixels: out)
  }
}
