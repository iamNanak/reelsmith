---
'@reelsmith/schema': minor
---

Camera accents: `camera.moves[].kind` adds `punch` and `hit`, short accents on one stressed word
(`range.startMs` is the moment, `range.endMs` 200–1500 ms later). Default scale is 1.04 for a punch
and 1.06 for a hit; punch-in and zoom keep 1.15. New checks: `CAMERA_SCALE_RANGE` and
`CAMERA_ACCENT_RANGE` (errors); `CAMERA_ACCENT_CUT`, `CAMERA_ACCENTS_CLOSE` and
`CAMERA_ACCENTS_MANY` (warnings). Accents may sit inside a punch-in or zoom; `CAMERA_OVERLAP`
now applies within each layer and counts a punch's 120 ms lead-in.
