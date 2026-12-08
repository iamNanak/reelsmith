---
'@reelsmith/render': patch
---

Renders on x64 Linux and Windows are byte-identical to before the render speed steps again. Band compositing and skipping the speaker redraw over its own footage both rest on Skia blending a frame's own pixels over its opaque copy without changing a byte; arm64 builds of @napi-rs/canvas do, x64 builds round some blends one step off. `createRenderer` now probes this once per process (every channel value at every alpha, about 15 ms) and turns both speed paths on only where it holds; elsewhere every frame takes the whole-frame path and the speaker is always drawn.

The band path also keeps one canvas pair per band height (up to four) instead of making a new pair every time the band changes height. The public API is unchanged.
