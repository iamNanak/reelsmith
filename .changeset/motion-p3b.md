---
'@reelsmith/viz': minor
'@reelsmith/render': minor
'@reelsmith/mcp': patch
---

Object pictures and the `scene` template. viz: `versus` sides, `comparison-bars` items and
`short-list` items take an optional `image` (an absolute .png/.jpg/.webp path, `icon:<name>` or
`emoji:<…>`; `pictureSlot`, `pictureItems`); with no room the pictures are dropped and
`PICTURES_DROPPED` warns. `DisplayImage` gains `fit?: 'contain'`. New `scene` template (up to 6
pieces on a 3x3 grid, arrows and lines that draw on, pieces appearing on spoken words) and an
optional template hook `anchorChecks`. render: draws `fit: 'contain'` images whole, never
stretched. mcp: image-path checks skip `icon:` and `emoji:` references.
