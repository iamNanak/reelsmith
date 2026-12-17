---
'@reelsmith/viz': minor
---

Motion foundations: display items may carry a `transform`, images a `radius` and rects a
`gradient`; nine named entrances (`pop` and `bounce` are the only ones that overshoot); optional
word-driven `actions` (`actionsSlot`, `VisualAction`) with plan issues; and a reel-wide motion
family (`pop`, `slide`, `type`). Templates accept `entrance` and `actions` from Phase 2/3; until
then the slot check rejects them. With none of them set, every frame is unchanged.
