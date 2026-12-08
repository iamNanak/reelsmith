---
'@reelsmith/encode': minor
---

Grade ranges are drawn on the footage in frame mode and source mode: each range is a graded copy
overlaid only inside its frames (`lut3d` and `overlay` with `enable`), its alpha the strength
times frame-exact fades. A base grade at strength 0 no longer drops the ranges. Plans without
ranges build the same ffmpeg graph as before. New owned CC0 LUT `contrast`.
