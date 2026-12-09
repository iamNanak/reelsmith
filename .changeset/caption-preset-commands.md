---
'@reelsmith/edit': minor
'@reelsmith/mcp': minor
---

Agents can pick and tweak caption presets: `list_assets` shows each style's caption presets (the
default marked), and `revise` takes `set_caption_preset`, `set_caption_tweaks` (merged over earlier
tweaks) and `clear_caption_tweaks`, backed by undoable `setCaptionPreset`, `setCaptionTweaks` and
`clearCaptionTweaks` in `@reelsmith/edit`.

`setCaptionTweaks` merges `pop` field by field, so setting only `pop.scale` keeps an earlier
`pop.ms` or `pop.spacing` (it used to drop them). `set_caption_tweaks` documents
`pop.spacing: "keep" | "full"`.

Empty tweaks (`{}` or `{ pop: {} }`) are `NO_CHANGE` instead of writing an empty object and a new
plan id.

`list_assets` also puts each style's `captionPresets` in its structured reply, names the plan field
in the text line (`caption presets (captions.preset)`) and skips styles that have no presets.
