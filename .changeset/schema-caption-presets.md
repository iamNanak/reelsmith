---
'@reelsmith/schema': minor
---

Caption presets: optional `captions.preset` (an id) and `captions.tweaks` (`lines`, `sizePx`,
`bottomY`, `uppercase`, `pop`, all within fixed ranges). Neither has a default, so existing plans
parse and hash exactly as before. New exports `CaptionTweaksSchema` and `CaptionTweaks`.
