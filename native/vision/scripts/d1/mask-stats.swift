// D1 spike tool (throwaway): frame-to-frame mask stability.
//
// stdin: gray8 mask frames (W*H each). arg 3: a raw gray8 file of the same clip's video frames
// at a small size (MW*MH each), used to find "mostly still" frames.
// A frame is "still" when the video's mean absolute difference from the previous frame is
// below STILL_MAD (0...255 scale). IoU uses mask >= 128 as "person"; two empty masks count as 1.
//
// usage: mask-stats W H motion.gray MW MH  → one JSON line on stdout
import Foundation

let stillMad = 1.5
let args = CommandLine.arguments
let (w, h) = (Int(args[1])!, Int(args[2])!)
let motionData = try! Data(contentsOf: URL(fileURLWithPath: args[3]))
let motionFrameSize = Int(args[4])! * Int(args[5])!

func motion(_ index: Int) -> Double? {
  let start = index * motionFrameSize
  let previous = start - motionFrameSize
  guard previous >= 0, start + motionFrameSize <= motionData.count else { return nil }
  var sum = 0
  for i in 0..<motionFrameSize {
    sum += abs(Int(motionData[start + i]) - Int(motionData[previous + i]))
  }
  return Double(sum) / Double(motionFrameSize)
}

func iou(_ a: [UInt8], _ b: [UInt8]) -> Double {
  var inter = 0
  var union = 0
  for i in 0..<a.count {
    let x = a[i] >= 128
    let y = b[i] >= 128
    if x && y { inter += 1 }
    if x || y { union += 1 }
  }
  return union == 0 ? 1 : Double(inter) / Double(union)
}

func percentile(_ values: [Double], _ p: Double) -> Double {
  guard !values.isEmpty else { return .nan }
  let sorted = values.sorted()
  return sorted[min(sorted.count - 1, Int(Double(sorted.count - 1) * p))]
}

let frameBytes = w * h
let input = FileHandle.standardInput
var previous: [UInt8]?
var all: [Double] = []
var still: [Double] = []
var coverage: [Double] = []
var index = 0
while true {
  var frame = Data()
  while frame.count < frameBytes {
    guard let chunk = try? input.read(upToCount: frameBytes - frame.count), !chunk.isEmpty else { break }
    frame.append(chunk)
  }
  if frame.count < frameBytes { break }
  let bytes = [UInt8](frame)
  coverage.append(Double(bytes.reduce(0) { $0 + Int($1) }) / Double(frameBytes * 255))
  if let previous {
    let value = iou(previous, bytes)
    all.append(value)
    if let m = motion(index), m < stillMad { still.append(value) }
  }
  previous = bytes
  index += 1
}

func mean(_ v: [Double]) -> Double { v.isEmpty ? .nan : v.reduce(0, +) / Double(v.count) }
func r(_ v: Double) -> Any { v.isNaN ? NSNull() : NSDecimalNumber(string: String(format: "%.3f", v)) }

let result: [String: Any] = [
  "frames": index,
  "meanCoverage": r(mean(coverage)),
  "iouMean": r(mean(all)), "iouP5": r(percentile(all, 0.05)), "iouMin": r(all.min() ?? .nan),
  "stillPairs": still.count,
  "stillIouMean": r(mean(still)), "stillIouP5": r(percentile(still, 0.05)),
  "stillIouMin": r(still.min() ?? .nan),
]
let json = try! JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
print(String(decoding: json, as: UTF8.self))
