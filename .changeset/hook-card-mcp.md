---
'@reelsmith/mcp': patch
'@reelsmith/render': patch
---

Hook card for agents (decision 0013). render's `StyleSummary` gains `hookPresets` (id, label,
description, palettes with the default first, positions, maxChars, maxLines, defaultMs,
isDefault; empty without hooks.json). `list_assets` prints each style's hook presets (text and
structured reply). `revise`'s `swap_style` keeps the slots and fits the hook to the new style:
a preset, palette or position it lacks is dropped so the new style's default applies, with a
`HOOK_PRESET_FALLBACK` warning in the same reply (one undo step). The `story` starter plan
pre-fills `style.slots.hook.text` from the title when the style has hook presets (shortened at a
word to the default preset's `maxChars`; none with an emoji). plan_edit, revise, undo and redo
say which frames to look at when the plan has a hook; render's reply gives the exact `atMs`.
