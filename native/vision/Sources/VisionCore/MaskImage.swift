/// A packed 8-bit grayscale mask: 0 = background, 255 = person.
public struct MaskImage: Equatable, Sendable {
  public let width: Int
  public let height: Int
  public var pixels: [UInt8]

  public init(width: Int, height: Int, pixels: [UInt8]) {
    precondition(pixels.count == width * height, "mask pixel count does not match size")
    self.width = width
    self.height = height
    self.pixels = pixels
  }

  public static func empty(width: Int, height: Int) -> MaskImage {
    MaskImage(width: width, height: height, pixels: [UInt8](repeating: 0, count: width * height))
  }

  /// Mean mask value in 0...1 (the share of the frame that is "person").
  public var coverage: Double {
    guard !pixels.isEmpty else { return 0 }
    let sum = pixels.reduce(0) { $0 + Int($1) }
    return Double(sum) / Double(pixels.count * 255)
  }
}
