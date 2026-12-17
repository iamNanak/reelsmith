---
'@reelsmith/mcp': minor
---

`plan_edit` warns about retention and craft problems, all as warnings that never block a render:
`NO_HOOK`, `COVER_TEXT_WORDS`, `COVER_OUTSIDE_CROP`, `LOOP_BREAKER`, `CUT_OFF_BEAT`,
`GRADE_STRONG_ON_SKIN` and `VISUAL_UNDER_APP_UI`. `LOOP_MISMATCH` is a render output check, not a
`plan_edit` check; it is skipped when the plan has a hook card. `STATIC_STRETCH` now fires
after 5 s of nothing changing (was 6 s). The Mural guide gains a "Motion and retention" section
and the new codes in its pitfalls table; the reelsmith skill is split into a router plus
captions, visuals, B-roll and story skills.
