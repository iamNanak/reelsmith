---
'@reelsmith/mcp': minor
---

New `plan_edit` warnings (decision 0015): `HOOK_STILL` (nothing changes on screen by 2 s),
`STATIC_STRETCH` (more than 6 s with no change), `FLASH_PIECE` (a kept piece under 300 ms between
cuts), `LATE_FIRST_WORD` and `TRAILING_SILENCE` (the reel starts or ends on silence),
`VISUAL_TOO_SHORT`, `VISUAL_REPEAT`, `VISUAL_DUPLICATE` and `FOOTAGE_UPSCALED` (footage blown up
past 1.3×). None blocks a render; each hint names the fix.
