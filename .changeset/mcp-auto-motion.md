---
'@reelsmith/mcp': minor
---

`revise` op `auto_motion { intensity? }` (`subtle` | `normal` | `punchy`, default `normal`): fills a
plan with camera motion from the analysis so a talking head never sits still for long. Punch-ins
and zooms in turn, one per 4–6 s beat, in the gaps between the plan's own moves and outside split
visuals; punch/hit accents on featured, emphasised and number words up to the plan's three, a
second or more apart and off punch-in jumps; a whoosh on the hook card, on hard cuts (700 ms or
more) and, from `normal` up, on featured cards, spaced out and at -20 to -13 dB. Added items get
`auto-` ids, so a re-run replaces only its own. The `edit_reel` prompt and server instructions now
ask agents to run it after `plan_edit`.
