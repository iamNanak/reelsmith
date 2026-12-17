---
'@reelsmith/mcp': minor
---

`plan_edit` checks visual actions (`data.actions`) against the cuts and the anchor, warning with
`ACTION_WORD_CUT` and `ACTIONS_TOO_CLOSE` and reporting `ACTION_OUTSIDE_ANCHOR` and
`ACTIONS_OUT_OF_ORDER` (`ACTION_TARGET_UNKNOWN` applies once templates supply target names).
Templates accept `data.actions` from Phase 2/3; until then the slot check rejects it. The
existing style-slot check now also rejects an unknown `motion.family` (`SLOT_INVALID` at
`style.slots.motion.family`).
