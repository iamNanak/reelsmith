---
'@reelsmith/schema': minor
'@reelsmith/render': minor
---

B-roll `collage` layout (ADR 0019): 2 to 4 still pictures (`path` plus `extraPaths`) in a grid above
the captions, on black. Tiles appear one after another; with `holdMs` an outline steps from tile to
tile. A video in a collage is a `BROLL_VIDEO_IN_RUN` error for now. Plans without a collage render
as before.
