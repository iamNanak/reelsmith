---
'@reelsmith/render': patch
---

A B-roll transition whose easing undershoots no longer takes the picture's scale to 0 or below
(the render failed with INTERNAL); scale stays at 0.01 or more, like opacity stays in 0..1.
