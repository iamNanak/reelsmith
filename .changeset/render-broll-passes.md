---
'@reelsmith/render': minor
---

B-roll checks, placement and passes (decision 0014). `createValidateBroll` gives plan_edit and
render the same warnings (style defaults, unknown transition, split fallback per canvas, low
resolution, ignored `trimStartMs`) and the `BROLL_VIDEO_NOT_YET` error; `hookBrollIssues` adds
`BROLL_HOOK_DELAYED` / `BROLL_HOOK_OVERLAP` next to the hook's visual checks, and
`PreparedRender.brollStyle` carries the style's look or the built-in one. `setUpBrollScene` and
`placeBroll` schedule and lay out each picture per canvas (a split blocked by top-half captions
becomes a card with `BROLL_SPLIT_FALLBACK`), and two `BrollPass` layers draw them: cutouts under
the speaker, the rest before the hook card. A render without B-roll draws exactly as before.
