---
'@reelsmith/mcp': minor
---

`plan_edit` checks visual steps against the anchor and the cuts (`STEP_OUTSIDE_ANCHOR`,
`STEPS_OUT_OF_ORDER`, `STEP_TARGET_UNKNOWN`, `STEP_WORD_CUT`, `STEPS_TOO_CLOSE`) and reports an
unknown `motion.family` as a plan error.
