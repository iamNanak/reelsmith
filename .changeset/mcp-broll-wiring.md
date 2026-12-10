---
'@reelsmith/mcp': minor
---

B-roll in plan_edit, revise, render and list_assets (decision 0014). `broll[].path` expands `~`,
`file://` and quotes like `source.path`. plan_edit inspects and probes each B-roll file once
(new `BrollProbe` port over encode's `probeBroll`) and runs render's B-roll checks on the facts:
`BROLL_FILE_NOT_FOUND`, `BROLL_NOT_READABLE`, `BROLL_HEIC_UNSUPPORTED`, `BROLL_VIDEO_NOT_YET`,
and an `SFX_UNKNOWN` warning with a did-you-mean for an unknown B-roll sound. Its reply names the
look times of each B-roll. render probes the files again and hands them to render as `broll`,
so a picture deleted after plan_edit fails the job with `BROLL_FILE_NOT_FOUND` and a changed one
is drawn as it is now. list_assets lists each style's B-roll transitions with their sounds, and
the built-in `fade` for a style without its own B-roll look. A plan without B-roll touches no
file and keeps its planId.
