---
'@reelsmith/mcp': minor
---

`plan_edit` checks visual steps against the cuts and the anchor, warning with `STEP_WORD_CUT` and
`STEPS_TOO_CLOSE` and reporting `STEP_OUTSIDE_ANCHOR`, `STEPS_OUT_OF_ORDER` and
`STEP_TARGET_UNKNOWN`. The existing style-slot check now also rejects an unknown `motion.family`
(`SLOT_INVALID` at `style.slots.motion.family`).
