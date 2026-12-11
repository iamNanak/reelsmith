import Foundation

/// Everything the CLI touches in the outside world, so tests can swap each piece.
public struct CLIEnvironment {
  public var input: ByteSource
  public var output: ByteSink
  public var writeError: (String) -> Void
  public var clock: () -> Double
  public var os: OperatingSystemVersion
  public var makeSegmenter: (SegmentQuality) -> Segmenting
  public var makeTextFinder: () -> TextFinding

  public init(
    input: ByteSource, output: ByteSink, writeError: @escaping (String) -> Void,
    clock: @escaping () -> Double, os: OperatingSystemVersion,
    makeSegmenter: @escaping (SegmentQuality) -> Segmenting,
    makeTextFinder: @escaping () -> TextFinding = { VisionTextFinder() }
  ) {
    self.input = input
    self.output = output
    self.writeError = writeError
    self.clock = clock
    self.os = os
    self.makeSegmenter = makeSegmenter
    self.makeTextFinder = makeTextFinder
  }

  /// The real process: stdin, stdout, stderr, the wall clock and Apple Vision.
  public static func live() -> CLIEnvironment {
    CLIEnvironment(
      input: FileDescriptorStream(fd: STDIN_FILENO),
      output: FileDescriptorStream(fd: STDOUT_FILENO),
      writeError: { FileHandle.standardError.write(Data($0.utf8)) },
      clock: { ProcessInfo.processInfo.systemUptime },
      os: ProcessInfo.processInfo.operatingSystemVersion,
      makeSegmenter: { PersonSegmenter(quality: $0) }
    )
  }
}

public enum CLI {
  public static func run(arguments: [String], environment: CLIEnvironment) -> ExitCode {
    let diagnostics = Diagnostics(write: environment.writeError, clock: environment.clock)
    let command: Command
    do {
      command = try ArgumentParser.parse(arguments)
    } catch {
      diagnostics.error(code: "BAD_ARGS", message: error.message + "\n" + usage)
      return .badArguments
    }
    if case .version = command {
      return writeVersion(environment)
    }
    guard VersionInfo.isSupported(environment.os) else {
      let found = VersionInfo.macOSString(environment.os)
      diagnostics.error(
        code: "UNSUPPORTED_OS",
        message: "needs macOS \(VersionInfo.minimumMacOSMajor) or newer, found \(found)")
      return .unsupportedOS
    }
    switch command {
    case .segment(let options):
      return SegmentRun(options: options, environment: environment, diagnostics: diagnostics).run()
    case .text(let size):
      return TextRun(size: size, environment: environment, diagnostics: diagnostics).run()
    case .version:
      return writeVersion(environment)
    }
  }

  static func writeVersion(_ environment: CLIEnvironment) -> ExitCode {
    let line = VersionInfo.json(os: environment.os) + "\n"
    do {
      try Array(line.utf8).withUnsafeBytes { try environment.output.write($0) }
      return .ok
    } catch {
      return .ioFailure
    }
  }

  public static let usage = """
    usage: reelsmith-vision segment --in-size WxH --out-size WxH --quality fast|balanced|accurate [--ema A]
           reelsmith-vision text --in-size WxH
           reelsmith-vision version
    """
}
