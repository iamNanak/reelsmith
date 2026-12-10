---
'@reelsmith/mcp': minor
'@reelsmith/analyze': minor
---

Clip finder for long videos: `find_clips` (sentence-bounded, ranked, graded spans with a
deterministic Hook/Flow/Value score; Trend unscored), `clip_frames`, `update_clips`,
`clip_to_plan` (a normal edit plan per clip, any canvas, optional cover image) and the `clip_copy`
prompt. analyze adds FFmpeg scene detection with cached per-shot keyframes
(`createShotScanner`, `createNodeShotScanner`) and a `SceneDescriber` port.
