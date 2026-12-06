import Foundation
import Testing

@testable import VisionCore

@Suite struct MaskWriterTests {
  @Test func writesPackedGrayFrames() throws {
    let sink = MemorySink()
    let writer = MaskWriter(sink: sink, outSize: FrameSize(width: 2, height: 1))
    try writer.write(MaskImage(width: 2, height: 1, pixels: [0, 255]))
    try writer.write(MaskImage(width: 2, height: 1, pixels: [7, 8]))
    #expect(sink.bytes == [0, 255, 7, 8])
    #expect(writer.framesWritten == 2)
  }

  @Test func passesSinkFailuresThrough() {
    let sink = MemorySink()
    sink.failWith = IOFailure(operation: "write", code: EPIPE)
    let writer = MaskWriter(sink: sink, outSize: FrameSize(width: 1, height: 1))
    #expect(throws: IOFailure(operation: "write", code: EPIPE)) {
      try writer.write(MaskImage(width: 1, height: 1, pixels: [1]))
    }
    #expect(writer.framesWritten == 0)
  }
}
