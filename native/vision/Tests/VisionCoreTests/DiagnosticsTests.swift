import Foundation
import Testing

@testable import VisionCore

@Suite struct DiagnosticsTests {
  final class Recorder {
    var lines: [String] = []
    var now = 0.0
    func objects() -> [[String: Any]] {
      lines.map { try! JSONSerialization.jsonObject(with: Data($0.utf8)) as! [String: Any] }
    }
  }

  private func make(_ recorder: Recorder) -> Diagnostics {
    Diagnostics(write: { recorder.lines.append($0) }, clock: { recorder.now }, progressInterval: 1)
  }

  @Test func startEventDescribesTheRun() {
    let recorder = Recorder()
    let options = SegmentOptions(
      inSize: FrameSize(width: 8, height: 4), outSize: FrameSize(width: 2, height: 1),
      quality: .accurate, ema: 0.5)
    make(recorder).start(options)
    let event = recorder.objects()[0]
    #expect(event["event"] as? String == "start")
    #expect(event["inSize"] as? String == "8x4")
    #expect(event["outSize"] as? String == "2x1")
    #expect(event["quality"] as? String == "accurate")
    #expect(event["ema"] as? Double == 0.5)
  }

  @Test func progressIsThrottledAndFinishIsAlwaysSent() {
    let recorder = Recorder()
    let diagnostics = make(recorder)
    for frame in 1...10 {
      recorder.now = Double(frame) * 0.25
      diagnostics.frameDone(frame)
    }
    diagnostics.finish(frames: 10)
    let events = recorder.objects()
    #expect(events.count == 3)  // at t=1.0, t=2.0, then the final one
    #expect(events[0]["frames"] as? Int == 4)
    #expect(events[0]["fps"] as? Double == 4)
    #expect(events.last?["done"] as? Bool == true)
    #expect(events.last?["frames"] as? Int == 10)
  }

  @Test func fpsIsWrittenWithOneDecimal() {
    let recorder = Recorder()
    let diagnostics = make(recorder)
    recorder.now = 0.3
    diagnostics.finish(frames: 1)  // 3.333… fps
    #expect(recorder.lines[0].contains("\"fps\":3.3,"), "\(recorder.lines[0])")
  }

  @Test func errorEventHasCodeAndMessage() {
    let recorder = Recorder()
    make(recorder).error(code: "TRUNCATED_FRAME", message: "short by 3 bytes")
    let event = recorder.objects()[0]
    #expect(event["event"] as? String == "error")
    #expect(event["code"] as? String == "TRUNCATED_FRAME")
    #expect(event["message"] as? String == "short by 3 bytes")
  }

  @Test func eachEventIsOneLine() {
    let recorder = Recorder()
    make(recorder).error(code: "X", message: "two\nlines")
    #expect(recorder.lines[0].hasSuffix("\n"))
    #expect(recorder.lines[0].dropLast().contains("\n") == false)
  }
}
