---
'@reelsmith/render': minor
---

Cues placed from the head: a slot's `x-reelsmith` note may add
`"placement": { "to": "head", "overlapPx": 40 }`. Each cue of that slot then moves up or down
(translate only) so the template's text baseline sits `overlapPx` design pixels below the top of
the speaker's head, taken from the face track (face box top minus 0.42 face heights, median over
the cue). It stays below a 4% top margin and above the caption block. Without a face track the
cue keeps the template's height and the report warns `CUE_PLACEMENT_NO_FACE`. Without the field
nothing changes. Works on every canvas through the footage's cover fit. Mural opts in with 40.
