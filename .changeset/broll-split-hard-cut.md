---
'@reelsmith/render': patch
---

Split B-roll (`split-top`, `split-bottom`) now cuts in and out hard, like split visuals, instead of
fading its picture in over an empty black half. A transition named on a split warns
`BROLL_IGNORED_FIELD` when some plan canvas splits; a split that falls back to a card keeps it.
