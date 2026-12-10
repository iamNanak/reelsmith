---
'@reelsmith/render': minor
---

`Surface.drawImage` (internal compositor port): draws a picture scaled into a rect of the frame,
source-over with high-quality smoothing, at an opacity, inside an optional whole-pixel clip, with
optional rounded corners and an inside border. The napi compositor uploads each image once and
reuses it, and bands image frames like layers. Frames without images composite exactly as before.
