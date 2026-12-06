import Testing

@testable import VisionCore

@Suite struct FrameReaderTests {
  @Test func readsWholeFramesThenEnds() throws {
    let bytes = (0..<30).map { UInt8($0) }
    let reader = FrameReader(source: MemorySource(bytes, chunk: 4), frameByteCount: 10)
    var frames: [[UInt8]] = []
    while try reader.readFrame() {
      frames.append(reader.withFrame { Array($0) })
    }
    #expect(frames.count == 3)
    #expect(frames[1] == Array(10..<20).map { UInt8($0) })
  }

  @Test func emptyInputIsCleanEnd() throws {
    let reader = FrameReader(source: MemorySource([]), frameByteCount: 10)
    #expect(try reader.readFrame() == false)
  }

  @Test func truncatedLastFrameThrows() throws {
    let reader = FrameReader(source: MemorySource(Array(repeating: 1, count: 25)), frameByteCount: 10)
    #expect(try reader.readFrame())
    #expect(try reader.readFrame())
    #expect(throws: FrameReadError.truncated(expected: 10, received: 5)) {
      try reader.readFrame()
    }
  }

  @Test func countsFrames() throws {
    let reader = FrameReader(source: MemorySource(Array(repeating: 0, count: 40)), frameByteCount: 8)
    while try reader.readFrame() {}
    #expect(reader.framesRead == 5)
  }
}
