---
'@reelsmith/schema': minor
---

Add the Phase 2 optional plan fields (decision 0007): `visuals` (VizSpec with an id), `camera`
moves, `audio.sfx`, `grade`, and `style.profileId`, plus `StyleProfileSchema` for creator cloning
and `canvasSize()` for all five canvases. New checks: `DUPLICATE_ID` across the new items,
`CAMERA_OVERLAP`, `CAMERA_NOT_SORTED`, out-of-range visual words, camera ranges and sound times,
and a `SFX_CUT` warning. Every existing v1 plan parses unchanged.
