---
'@reelsmith/mcp': patch
---

plan_edit warns `VISUAL_CAPTIONS_MAY_MOVE` when a plan with captions and visuals renders a canvas
other than 9:16 from a clip with a face track. There render may move the captions off the
speaker's face, from encode's per-frame reframe crop, which only exists at render time; the
visuals are still checked against the style's usual caption band.
