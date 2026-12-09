---
'@reelsmith/render': minor
'@reelsmith/mcp': minor
---

Render uses the plan's caption preset and tweaks. `validateStyleSlots` reports
`CAPTION_PRESET_UNKNOWN` (with a did-you-mean or the style's preset list), tweak problems
(re-checked against the current style's design canvas, so a style swap re-checks them) and
`CAPTION_KEYWORD_NO_EMPHASIS`, alongside any slot issues; disabled captions skip these checks.
`resolveCaptionDesign` now returns `{ design, issues }`, and the caption band
(`Renderer.captionBox`, mcp `VisualCatalog.captionBox`, plan_edit's visual checks) takes the
plan's `{ preset, tweaks }`; an unknown preset gives the default band.
