---
'@reelsmith/schema': minor
---

B-roll (decision 0014): a new optional `broll` list in the edit plan (at most 40 items: `id`,
absolute `path`, word `anchor`, `layout` of full, fit, card, overlay, split-top, split-bottom or
cutout, and optional `trimStartMs`, `focus`, `position`, `transition`, `sound`; no defaults are
written). Ids join the `DUPLICATE_ID` check. New analysis checks (`brollIssues`): errors
`BROLL_WORD_CUT`, `BROLL_TOO_SHORT` (under 600 ms), `BROLL_OVERLAP`, `BROLL_OVERLAPS_VISUAL`,
`BROLL_CUTOUT_NO_PERSON` and `WORD_OUT_OF_RANGE` at `broll[i].anchor.endWord`; warning
`BROLL_IGNORED_FIELD`. Plans without `broll` are unchanged.
