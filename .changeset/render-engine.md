---
'@reelsmith/render': minor
---

The drawing engine and render loop (W1). `createRenderer({ stylesDir, fontsDir? })` returns
`render`, `listStyles` and `validateStyleSlots` per decision 0003. `render` draws background →
Lottie cue → masked speaker → word-by-word captions for every source frame into the sink and
returns a `RenderReport` with caption and cue events. It uses the hybrid engine from 0006:
@napi-rs/canvas composites, canvaskit-wasm draws Lottie (Skottie) and captions (Paragraph) with
only the bundled Noto fonts. New dependencies: canvaskit-wasm 0.42.0 (BSD-3-Clause),
@napi-rs/canvas 1.2.1 (MIT). Exports the `FrameSource`, `FrameSink` and `RgbaFrame` ports.
