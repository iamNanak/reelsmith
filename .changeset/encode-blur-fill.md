---
'@reelsmith/encode': minor
---

Blur-fill for letterboxed and pillarboxed clips: before framing, encode samples 12 keyframes and
looks for flat white or black bars on two opposite sides that hold across the clip. When found,
the real picture is cut out, drawn 1.5× its fit size (following the face like auto-reframe) over a
blurred, darkened copy of itself. Frames and `crops()` carry a crop that maps display points
exactly, so render places faces, masks, captions and cues with no change. Clips without bars build
the same ffmpeg graph as before. New required filters: gblur, lutyuv, overlay, pad, split.
