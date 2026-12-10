---
'@reelsmith/render': minor
---

The render job draws B-roll pictures (decision 0014). `RenderRequest.broll` takes the probed
facts of the plan's B-roll files by id; the job runs `validateBroll` (now also on `Renderer`),
schedules the B-roll with the scene, places it once the captions are laid out, decodes every
picture before the first frame and adds the B-roll passes. B-roll splits join the split windows,
and back cue events are cut while a covering B-roll is on. A B-roll id with no media fact fails
with `BROLL_MEDIA_MISSING`. `BrollMedia`, `BrollMediaMap` and `ValidateBroll` are exported. A plan
without B-roll renders the same frames as before and never calls the decoder.
