---
'@reelsmith/schema': minor
---

Caption presets: optional `captions.preset` (an id) and `captions.tweaks` (`lines`, `sizePx`,
`bottomY`, `uppercase`, `pop`, all within fixed ranges). Neither has a default, so existing plans
parse and hash exactly as before. New exports `CaptionTweaksSchema` and `CaptionTweaks`.

`captions.tweaks.pop` gains optional `spacing` (`"keep"` or `"full"`, no default; lead-approved,
decision 0011 "Added Dec 9: pop spacing"). A plan without it parses and hashes as before.
