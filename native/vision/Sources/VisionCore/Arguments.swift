import Foundation

/// A frame size in pixels, written `WxH` on the command line.
public struct FrameSize: Equatable, Sendable, CustomStringConvertible {
  public static let maxSide = 8192

  public let width: Int
  public let height: Int

  public init(width: Int, height: Int) {
    self.width = width
    self.height = height
  }

  public var pixelCount: Int { width * height }
  public var description: String { "\(width)x\(height)" }

  /// Parses `WxH` with both sides in 1...maxSide; nil for anything else.
  public static func parse(_ text: String) -> FrameSize? {
    let parts = text.split(separator: "x", omittingEmptySubsequences: false)
    guard parts.count == 2, let w = Int(parts[0]), let h = Int(parts[1]) else { return nil }
    guard (1...maxSide).contains(w), (1...maxSide).contains(h) else { return nil }
    return FrameSize(width: w, height: h)
  }
}

/// Apple Vision person-segmentation quality level.
public enum SegmentQuality: String, CaseIterable, Sendable {
  case fast, balanced, accurate
}

public struct SegmentOptions: Equatable, Sendable {
  public let inSize: FrameSize
  public let outSize: FrameSize
  public let quality: SegmentQuality
  /// Weight of the newest mask in exponential smoothing, in (0, 1]. nil means no smoothing.
  public let ema: Double?

  public init(inSize: FrameSize, outSize: FrameSize, quality: SegmentQuality, ema: Double?) {
    self.inSize = inSize
    self.outSize = outSize
    self.quality = quality
    self.ema = ema
  }
}

public enum Command: Equatable, Sendable {
  case segment(SegmentOptions)
  /// Finds text in BGRA frames of `FrameSize` read from stdin; one JSON line out per frame.
  case text(FrameSize)
  case version
}

public enum ArgumentError: Error, Equatable, Sendable {
  case missingCommand
  case unknownCommand(String)
  case unexpectedArgument(String)
  case unknownFlag(String)
  case duplicateFlag(String)
  case missingValue(String)
  case missingFlag(String)
  case invalidSize(String)
  case invalidQuality(String)
  case invalidEma(String)

  public var message: String {
    switch self {
    case .missingCommand: return "missing command: expected 'segment', 'text' or 'version'"
    case .unknownCommand(let c):
      return "unknown command '\(c)': expected 'segment', 'text' or 'version'"
    case .unexpectedArgument(let a): return "unexpected argument '\(a)'"
    case .unknownFlag(let f): return "unknown flag '\(f)'"
    case .duplicateFlag(let f): return "flag '\(f)' given more than once"
    case .missingValue(let f): return "flag '\(f)' needs a value"
    case .missingFlag(let f): return "missing required flag '\(f)'"
    case .invalidSize(let s):
      return "invalid size '\(s)': expected WxH, each side 1...\(FrameSize.maxSide)"
    case .invalidQuality(let q): return "invalid quality '\(q)': expected fast|balanced|accurate"
    case .invalidEma(let e): return "invalid ema '\(e)': expected a number in (0, 1]"
    }
  }
}

/// Parses the CLI arguments (without the program name) into a `Command`.
public enum ArgumentParser {
  static let segmentFlags: Set<String> = ["--in-size", "--out-size", "--quality", "--ema"]
  static let textFlags: Set<String> = ["--in-size"]

  public static func parse(_ args: [String]) throws(ArgumentError) -> Command {
    guard let first = args.first else { throw .missingCommand }
    let rest = Array(args.dropFirst())
    switch first {
    case "version":
      if let extra = rest.first { throw .unexpectedArgument(extra) }
      return .version
    case "segment":
      return .segment(try parseSegment(flags: try collectFlags(rest)))
    case "text":
      let flags = try collectFlags(rest, allowed: textFlags)
      return .text(try size(flags, "--in-size"))
    default:
      throw .unknownCommand(first)
    }
  }

  static func collectFlags(
    _ args: [String], allowed: Set<String> = segmentFlags
  ) throws(ArgumentError) -> [String: String] {
    var flags: [String: String] = [:]
    var index = 0
    while index < args.count {
      let flag = args[index]
      guard allowed.contains(flag) else { throw .unknownFlag(flag) }
      guard index + 1 < args.count else { throw .missingValue(flag) }
      guard flags[flag] == nil else { throw .duplicateFlag(flag) }
      flags[flag] = args[index + 1]
      index += 2
    }
    return flags
  }

  static func parseSegment(flags: [String: String]) throws(ArgumentError) -> SegmentOptions {
    let inSize = try size(flags, "--in-size")
    let outSize = try size(flags, "--out-size")
    guard let qualityText = flags["--quality"] else { throw .missingFlag("--quality") }
    guard let quality = SegmentQuality(rawValue: qualityText) else {
      throw .invalidQuality(qualityText)
    }
    return SegmentOptions(
      inSize: inSize, outSize: outSize, quality: quality, ema: try ema(flags["--ema"]))
  }

  static func size(_ flags: [String: String], _ name: String) throws(ArgumentError) -> FrameSize {
    guard let text = flags[name] else { throw .missingFlag(name) }
    guard let size = FrameSize.parse(text) else { throw .invalidSize(text) }
    return size
  }

  static func ema(_ text: String?) throws(ArgumentError) -> Double? {
    guard let text else { return nil }
    guard let value = Double(text), value > 0, value <= 1 else { throw .invalidEma(text) }
    return value
  }
}
