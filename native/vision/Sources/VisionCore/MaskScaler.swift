/// Resizes Vision's mask (whose size depends on the quality level) to the caller's `--out-size`.
///
/// Bilinear on purpose: sharper filters such as Lanczos overshoot at the mask edge, leaving a
/// faint "ghost" ring of non-zero values around the person, which shows as a halo once text sits
/// behind them. Bilinear output always stays between its neighbours, so 0 stays 0 and values
/// stay in 0...255.
public struct MaskScaler: Sendable {
  public let outSize: FrameSize

  public init(outSize: FrameSize) { self.outSize = outSize }

  public func scale(_ mask: MaskImage) -> MaskImage {
    if mask.width == outSize.width && mask.height == outSize.height { return mask }
    let xs = Self.taps(from: mask.width, to: outSize.width)
    let ys = Self.taps(from: mask.height, to: outSize.height)
    var out = [UInt8](repeating: 0, count: outSize.pixelCount)
    mask.pixels.withUnsafeBufferPointer { src in
      out.withUnsafeMutableBufferPointer { dst in
        for (row, y) in ys.enumerated() {
          let top = y.low * mask.width
          let bottom = y.high * mask.width
          for (col, x) in xs.enumerated() {
            let upper = Float(src[top + x.low]) * (1 - x.weight) + Float(src[top + x.high]) * x.weight
            let lower = Float(src[bottom + x.low]) * (1 - x.weight) + Float(src[bottom + x.high]) * x.weight
            dst[row * outSize.width + col] = UInt8(upper * (1 - y.weight) + lower * y.weight + 0.5)
          }
        }
      }
    }
    return MaskImage(width: outSize.width, height: outSize.height, pixels: out)
  }

  struct Tap {
    let low: Int
    let high: Int
    let weight: Float
  }

  /// For each output index: the two source indices to blend and the weight of the second.
  /// Pixel centres are aligned, and positions past the border are clamped.
  static func taps(from source: Int, to target: Int) -> [Tap] {
    let ratio = Float(source) / Float(target)
    return (0..<target).map { index in
      let position = min(max((Float(index) + 0.5) * ratio - 0.5, 0), Float(source - 1))
      let low = Int(position)
      return Tap(low: low, high: min(low + 1, source - 1), weight: position - Float(low))
    }
  }
}
