import CoreGraphics
import CoreText
import CoreVideo
import Foundation
import Testing

@testable import VisionCore

/// A grey 480×848 frame with a short white caption whose middle sits at 60% of the height.
func captionFrame(size: FrameSize = FrameSize(width: 480, height: 848)) -> [UInt8] {
  var bytes = [UInt8](repeating: 90, count: size.pixelCount * 4)
  bytes.withUnsafeMutableBytes { raw in
    let space = CGColorSpaceCreateDeviceRGB()
    let info = CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
    guard
      let context = CGContext(
        data: raw.baseAddress, width: size.width, height: size.height, bitsPerComponent: 8,
        bytesPerRow: size.width * 4, space: space, bitmapInfo: info)
    else { return }
    let font = CTFontCreateWithName("Helvetica-Bold" as CFString, 26, nil)
    let white = CGColor(red: 1, green: 1, blue: 1, alpha: 1)
    let attributes = [kCTFontAttributeName: font, kCTForegroundColorAttributeName: white] as CFDictionary
    let text = CFAttributedStringCreate(nil, "yuan by October" as CFString, attributes)!
    let line = CTLineCreateWithAttributedString(text)
    // CoreGraphics counts up from the bottom: 60% down is 40% up, less half a line.
    context.textPosition = CGPoint(x: 150, y: Double(size.height) * 0.4 - 9)
    CTLineDraw(line, context)
  }
  return bytes
}

@Suite struct TextFinderTests {
  @Test func findsACaptionAtSixtyPercentHeight() throws {
    let size = FrameSize(width: 480, height: 848)
    let frame = try captionFrame(size: size).withUnsafeBytes {
      try PixelBufferFactory(size: size).make(from: $0)
    }
    let boxes = try VisionTextFinder().find(frame)
    let caption = try #require(boxes.first { $0.text.lowercased().contains("october") })
    #expect(abs(caption.y + caption.height / 2 - 0.6) < 0.03)
    #expect(caption.x > 0.2 && caption.x + caption.width < 0.85)
  }

  @Test func findsNothingOnAPlainFrame() throws {
    let size = FrameSize(width: 64, height: 64)
    let plain = [UInt8](repeating: 90, count: size.pixelCount * 4)
    let frame = try plain.withUnsafeBytes { try PixelBufferFactory(size: size).make(from: $0) }
    #expect(try VisionTextFinder().find(frame).isEmpty)
  }
}
