import CoreVideo
import Vision

/// Anything that turns one video frame into a person mask (lets tests swap in a fake).
public protocol Segmenting: AnyObject {
  func segment(_ frame: CVPixelBuffer) throws -> MaskImage
}

public struct SegmentationError: Error, Sendable {
  public let message: String
}

/// Person masks from Apple Vision (`VNGeneratePersonSegmentationRequest`, macOS 12+).
///
/// One request object and one `VNSequenceRequestHandler` are kept for the whole clip. The
/// request is stateful: Vision uses earlier frames to keep the mask steady from frame to frame,
/// which a fresh per-frame handler would lose. Vision masks every person it sees as one mask;
/// a frame with nobody in it gives an empty mask, not an error.
public final class PersonSegmenter: Segmenting {
  private let handler = VNSequenceRequestHandler()
  private let request = VNGeneratePersonSegmentationRequest()

  public init(quality: SegmentQuality) {
    request.qualityLevel = Self.visionLevel(quality)
    request.outputPixelFormat = kCVPixelFormatType_OneComponent8
  }

  public func segment(_ frame: CVPixelBuffer) throws -> MaskImage {
    do {
      try handler.perform([request], on: frame)
    } catch {
      throw SegmentationError(message: "Vision request failed: \(error.localizedDescription)")
    }
    guard let observation = request.results?.first else {
      return MaskImage.empty(width: CVPixelBufferGetWidth(frame), height: CVPixelBufferGetHeight(frame))
    }
    let mask = observation.pixelBuffer
    return MaskImage(
      width: CVPixelBufferGetWidth(mask),
      height: CVPixelBufferGetHeight(mask),
      pixels: PixelBufferFactory.packedBytes(of: mask, bytesPerPixel: 1)
    )
  }

  static func visionLevel(_ quality: SegmentQuality) -> VNGeneratePersonSegmentationRequest.QualityLevel {
    switch quality {
    case .fast: return .fast
    case .balanced: return .balanced
    case .accurate: return .accurate
    }
  }
}
