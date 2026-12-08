---
'@reelsmith/render': patch
---

Compositing is faster with the same output bytes. A frame whose layers (captions, cues, visuals) cover at most 70 % of the rows now sends only those rows through Skia, on a canvas as tall as the band, and copies every other row straight from the footage; a frame with nothing drawn over it skips Skia altogether. Camera moves, splits and bigger layers keep the whole-frame path, and the first camera frame after band frames first redraws the previous frame, so it blends over the same pixels as before.

Inside the package, the napi surface now records drawing and composites at `read()` (the Surface port says callers must not change a frame's or region's bytes before the next read), and takes `bands` (default true, set in `createRenderer`; false is the switch back to whole frames) and `onComposite` (each read's path, for tests and benchmarks). The public API is unchanged.
