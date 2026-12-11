import CoreVideo
import Foundation
import Vision

/// One line of text Vision found, in 0–1 frame units with the origin at the top left.
public struct TextBox: Equatable, Sendable {
  public let x: Double
  public let y: Double
  public let width: Double
  public let height: Double
  public let text: String
  public let confidence: Double

  public init(x: Double, y: Double, width: Double, height: Double, text: String, confidence: Double) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
    self.text = text
    self.confidence = confidence
  }

  var json: [String: Any] {
    [
      "x": rounded(x), "y": rounded(y), "w": rounded(width), "h": rounded(height),
      "text": text, "confidence": rounded(confidence),
    ]
  }

  private func rounded(_ value: Double) -> NSDecimalNumber {
    NSDecimalNumber(string: String(format: "%.4f", value))
  }
}

public protocol TextFinding {
  func find(_ frame: CVPixelBuffer) throws -> [TextBox]
}

/// Apple Vision text recognition at the accurate level: small burned-in captions included.
public final class VisionTextFinder: TextFinding {
  public init() {}

  public func find(_ frame: CVPixelBuffer) throws -> [TextBox] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    // Words are only matched against the line, so spelling fixes add nothing.
    request.usesLanguageCorrection = false
    let handler = VNImageRequestHandler(cvPixelBuffer: frame, options: [:])
    do {
      try handler.perform([request])
    } catch {
      throw SegmentationError(message: "text recognition failed: \(error.localizedDescription)")
    }
    return (request.results ?? []).compactMap { observation in
      guard let best = observation.topCandidates(1).first else { return nil }
      let box = observation.boundingBox
      // Vision's origin is bottom left.
      return TextBox(
        x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height,
        text: best.string, confidence: Double(best.confidence))
    }
  }
}
