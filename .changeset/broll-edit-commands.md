---
'@reelsmith/edit': minor
'@reelsmith/mcp': minor
---

B-roll edit commands: `addBroll`, `removeBroll` and `updateBroll` in `@reelsmith/edit` (new `broll`
plan slice; removing the last item drops the `broll` key). `revise` gains `add_broll`,
`remove_broll` and `update_broll`; their picture paths (`~`, `file://`, quotes, Windows paths) are
expanded exactly like `broll[].path` in plan_edit, and a bad one is reported at
`commands[i].broll.path` or `commands[i].changes.path`. The revise summary lists B-roll changes.
