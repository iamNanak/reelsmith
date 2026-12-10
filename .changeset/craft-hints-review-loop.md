---
'@reelsmith/mcp': minor
---

Agents get deterministic craft help so an unattended edit reads like a creator reel. `analyze`
(page 1) adds hints: featured-word candidates per 4–6 s beat (numbers, names, stressed words,
never glue words), caption emphasis candidates, and low-confidence words that look like misheard
names, with a nudge to fix them with `captions.replace`. `plan_edit` adds warnings that never
block: `EMPHASIS_GLUE_WORD`, `EMPHASIS_EMPTY`, `FEATURED_GLUE_WORD`, `FEATURED_SPARSE` (below one
cue per 6 s, for styles with a `featured` slot), `MUSIC_MISSING` and `CAMERA_MISSING` (reels over
30 s) and `LIKELY_MISHEARD`, each naming the words to use instead. `render`'s reply lists the
`look` times for a review round (the first frame and every featured cue's middle), and the
`edit_reel` prompt and server instructions spell out the loop: look, check, revise, render again,
two rounds at most.
