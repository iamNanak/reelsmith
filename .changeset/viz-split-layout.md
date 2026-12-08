---
'@reelsmith/viz': minor
---

Every template supports `layout: 'split'`: an opaque top panel with a 4 px accent seam, the
template laid out inside the panel, and a hard cut in and out on the visual's words (no lead,
hold, fade or rise). On a canvas that does not split, or with captions in the top half,
`layoutOn` falls back to full-screen, so the same visual validates on every canvas.
