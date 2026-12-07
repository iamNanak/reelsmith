---
'@reelsmith/analyze': minor
---

Person masks and a face track on every OS through ONNX Runtime (`onnxruntime-node` 1.31.1, MIT).
`createNodeOnnxAdapters()` returns an `OnnxMasker` (MediaPipe selfie segmentation, Apache-2.0)
that writes the same `person-mask.mkv` as the Apple Vision masker (FFV1 gray, display
orientation, longest side ≤ 960, one frame per grid frame, checked after writing), and an
`OnnxFaceTracker` (MediaPipe BlazeFace short range, Apache-2.0) that writes `face-track.json`
(`FaceTrackSchema`, the main face ten times a second, boxes as fractions of the upright frame).
`AnalyzeDeps.faces` is a new optional port: when it is set, `analysis.faces` is `none`, `ready`
or `unavailable`; a face-track failure never fails the analysis (warning only, like masks), and a
cached analysis without a face track is redone. Both models are in `MODEL_CATALOG` with sha256
and pinned URLs; `pnpm --filter @reelsmith/analyze models:fetch` downloads them into the
gitignored `models/` folder, and `pnpm --filter @reelsmith/analyze parity` compares the ONNX and
Apple Vision masks on golden clips (IoU per frame, still-pair flicker). Nothing is wired into the
mcp container yet.
