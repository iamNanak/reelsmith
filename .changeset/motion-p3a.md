---
'@reelsmith/viz': minor
'@reelsmith/mcp': minor
'@reelsmith/render': minor
---

Phase 3A: `key-word` takes a `glyph` (`icon:<lucide-name>` or `emoji:<emoji>`) and every visual
takes a named `data.entrance` (fade, rise, pop, bounce, slide-up, slide-left, draw-on, count-up,
type). viz exports `glyphSlot`, `parseGlyph`, `glyphItems`, `findIcons`, `entranceSlot` and
`ENTRANCE_NAMES`, and the emoji table grows from 38 to 124. mcp adds `find_icon` and two
`list_assets` lines. render's `DisplayStroke` gains `join` and it resolves emoji refs.
