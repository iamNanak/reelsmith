---
'@reelsmith/render': patch
---

Compositing is faster with the same output bytes: the masked speaker is no longer redrawn over its own footage on frames where nothing was drawn under it (no cue, no behind-speaker visual) and the camera is still, since that redraw changed no pixel.

Each finished frame is also handed to the encoder in the buffer the canvas read produced, instead of being copied into another one first.
