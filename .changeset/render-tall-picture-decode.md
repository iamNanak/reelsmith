---
'@reelsmith/render': patch
---

The picture source keeps very tall pictures sharp: a picture more than twice as long as wide (a
full-page screenshot) keeps its short side up to 1080 px, with its long side capped at 16 384 px,
instead of shrinking its long side to 2160. Pictures up to 2:1 decode exactly as before.
