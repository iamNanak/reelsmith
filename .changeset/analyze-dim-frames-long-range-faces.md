---
'@reelsmith/analyze': minor
---

The ONNX masker no longer drops the person on the first frames of a fade-in from black: when
the selfie model sees no one in a dim frame (99th-percentile luma under 128), it looks again on
a brightened copy (gain up to 8x).

The face tracker gains an optional second model, `blazeface-long-range` (MediaPipe's
long-range BlazeFace, Apache-2.0, pinned and checksummed in `MODEL_CATALOG`). It runs when short
range sees no face, on every fifth sample, and on every sample once it has changed a choice in
the clip. It splits a short-range box that holds two faces (or one much smaller face) onto the face nearest the last one, and
fills samples short range left empty with the face nearest the last one (never more than a
quarter of the frame away). Short range reads exactly the input it read before. Without the new
model downloaded, tracking is unchanged. The `FaceTracker` port and `face-track.json` are
unchanged.
