---
'@reelsmith/render': minor
---

Hook card checks (decision 0013): a hook on a style without a `hook` slot is `SLOT_INVALID`;
featured cues that would show during the hook start after it ends (or are dropped when no hold
is left) with `HOOK_OVERLAPS_CUE`; split screens and other visuals in the hook time are warned
about (`HOOK_OVERLAPS_SPLIT`, `HOOK_OVERLAPS_VISUAL`) in plan_edit and the render report.
`holdSplitsForHook` moves split windows after the hook. `ValidateStyleSlotsDeps.hookText`
optionally measures hook text so `HOOK_TEXT_OVERFLOW` reaches plan_edit as a warning.
