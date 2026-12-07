---
'@reelsmith/render': minor
---

Phase 2 render (P2-2, decision 0007). **All five canvases:** sizes come only from `canvasSize()`;
`RenderRequest.canvas` names the canvas (the plan's first by default, `CANVAS_NOT_IN_PLAN`
otherwise). Safe zones and the minimum text size scale with the frame, and a style's design
safe box is fitted and centred inside each canvas's safe box (`frameLayout`). Source frames of
the wrong size now fail `SOURCE_SIZE_MISMATCH` instead of throwing. 9:16 output is unchanged,
byte for byte. **Camera pass:** `plan.camera.moves` (punch-in or eased zoom) move the footage and
the speaker cut-out together; captions, cues and visuals stay fixed. `target: 'face'` reads
`RenderRequest.faceTrackPath` (`face-track.json`, checked with `FaceTrackSchema`, smoothed), and
falls back to the frame centre with a `FACE_TRACK_MISSING` warning. **Visual pass:** paints viz
display lists (rects, SVG paths with trim, text runs, images, theme tokens or `#rrggbbaa`,
opacity) through a local port shaped as agreed with `@reelsmith/viz`; `RendererDeps.visualFrames`
and `images` plug viz in. Without it, plans with visuals warn `VISUALS_UNAVAILABLE`.
**Registries:** `createStyleRegistry` (styles are folders, `STYLE_UNKNOWN` with did-you-mean),
registered slot binders, and an SkSL effect registry with a CanvasKit effect runner and a shared
effect contract test.
