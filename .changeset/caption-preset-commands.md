---
'@reelsmith/edit': minor
'@reelsmith/mcp': minor
---

Agents can pick and tweak caption presets: `list_assets` shows each style's caption presets (the
default marked), and `revise` takes `set_caption_preset`, `set_caption_tweaks` (merged over earlier
tweaks) and `clear_caption_tweaks`, backed by undoable `setCaptionPreset`, `setCaptionTweaks` and
`clearCaptionTweaks` in `@reelsmith/edit`.
