---
'@reelsmith/schema': minor
'@reelsmith/render': minor
---

B-roll `collage` layout (ADR 0019): 2 to 4 pictures or video clips (`path` plus `extraPaths`, mixed
freely) in a grid above the captions, on black. Tiles appear one after another; with `holdMs` an
outline steps from tile to tile. A clip tile plays from the item's `trimStartMs` (cropped around its
`focus`) from the moment it appears and holds its last frame if it ends first; clip checks
(length, HDR, low resolution) run per tile. Plans without a collage render as before.
