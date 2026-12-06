import Foundation

/// Machine-readable status on stderr: one JSON object per line, `"event"` is
/// `start`, `progress` or `error`. The Node side parses these; humans can read them too.
public final class Diagnostics {
  private let write: (String) -> Void
  private let clock: () -> Double
  private let progressInterval: Double
  private var startedAt = 0.0
  private var lastProgressAt = 0.0

  public init(write: @escaping (String) -> Void, clock: @escaping () -> Double, progressInterval: Double = 1) {
    self.write = write
    self.clock = clock
    self.progressInterval = progressInterval
  }

  public func start(_ options: SegmentOptions) {
    startedAt = clock()
    lastProgressAt = startedAt
    emit([
      "event": "start",
      "inSize": options.inSize.description,
      "outSize": options.outSize.description,
      "quality": options.quality.rawValue,
      "ema": options.ema.map { $0 as Any } ?? NSNull(),
    ])
  }

  /// Call after every frame; sends a progress event at most once per `progressInterval`.
  public func frameDone(_ frames: Int) {
    let now = clock()
    guard now - lastProgressAt >= progressInterval else { return }
    lastProgressAt = now
    emit(progress(frames: frames, now: now, done: false))
  }

  /// Final progress event, always sent on a clean end.
  public func finish(frames: Int) {
    emit(progress(frames: frames, now: clock(), done: true))
  }

  public func error(code: String, message: String) {
    emit(["event": "error", "code": code, "message": message])
  }

  private func progress(frames: Int, now: Double, done: Bool) -> [String: Any] {
    let elapsed = now - startedAt
    let fps = elapsed > 0 ? Double(frames) / elapsed : 0
    // A decimal keeps the JSON short ("92.2", not "92.200000000000003").
    let rounded = NSDecimalNumber(string: String(format: "%.1f", fps))
    return ["event": "progress", "frames": frames, "fps": rounded, "done": done]
  }

  private func emit(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
      let line = String(data: data, encoding: .utf8)
    else { return }
    write(line + "\n")
  }
}
