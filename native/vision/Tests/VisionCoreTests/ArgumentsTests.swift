import Testing

@testable import VisionCore

@Suite struct ArgumentsTests {
  private let valid = [
    "segment", "--in-size", "1080x1920", "--out-size", "540x960", "--quality", "balanced",
  ]

  @Test func parsesSegmentCommand() throws {
    let command = try ArgumentParser.parse(valid)
    let expected = SegmentOptions(
      inSize: FrameSize(width: 1080, height: 1920),
      outSize: FrameSize(width: 540, height: 960),
      quality: .balanced,
      ema: nil
    )
    #expect(command == .segment(expected))
  }

  @Test func parsesEma() throws {
    let command = try ArgumentParser.parse(valid + ["--ema", "0.6"])
    guard case .segment(let options) = command else {
      Issue.record("expected segment")
      return
    }
    #expect(options.ema == 0.6)
  }

  @Test func parsesText() throws {
    let command = try ArgumentParser.parse(["text", "--in-size", "480x848"])
    #expect(command == .text(FrameSize(width: 480, height: 848)))
    #expect(throws: ArgumentError.unknownFlag("--quality")) {
      try ArgumentParser.parse(["text", "--in-size", "8x8", "--quality", "fast"])
    }
    #expect(throws: ArgumentError.missingFlag("--in-size")) { try ArgumentParser.parse(["text"]) }
  }

  @Test func parsesVersion() throws {
    #expect(try ArgumentParser.parse(["version"]) == .version)
  }

  @Test(arguments: [
    ([], ArgumentError.missingCommand),
    (["frobnicate"], .unknownCommand("frobnicate")),
    (["version", "--x"], .unexpectedArgument("--x")),
    (["segment", "--in-size"], .missingValue("--in-size")),
    (["segment", "--bogus", "1"], .unknownFlag("--bogus")),
    (["segment", "--in-size", "10x10", "--out-size", "10x10"], .missingFlag("--quality")),
    (["segment", "--in-size", "10x10", "--in-size", "10x10"], .duplicateFlag("--in-size")),
  ])
  func rejectsMalformedInput(args: [String], error: ArgumentError) {
    #expect(throws: error) { try ArgumentParser.parse(args) }
  }

  @Test(arguments: ["0x10", "10x", "x10", "10*10", "-5x10", "10x10x10", "99999x10", ""])
  func rejectsBadSizes(text: String) {
    let args = ["segment", "--in-size", text, "--out-size", "10x10", "--quality", "fast"]
    #expect(throws: ArgumentError.invalidSize(text)) { try ArgumentParser.parse(args) }
  }

  @Test func rejectsUnknownQuality() {
    let args = ["segment", "--in-size", "8x8", "--out-size", "8x8", "--quality", "best"]
    #expect(throws: ArgumentError.invalidQuality("best")) { try ArgumentParser.parse(args) }
  }

  @Test(arguments: ["0", "1.5", "-0.1", "abc", "nan"])
  func rejectsBadEma(text: String) {
    #expect(throws: ArgumentError.invalidEma(text)) {
      try ArgumentParser.parse(valid + ["--ema", text])
    }
  }

  @Test func everyErrorHasAMessage() {
    #expect(ArgumentError.missingFlag("--quality").message.contains("--quality"))
  }
}
