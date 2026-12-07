---
'@reelsmith/viz': minor
---

Visuals keep clear of the captions. `VisualFrameRequest.captionBox` (optional, canvas px) is where
render's captions sit; viz then lays every placement out in the part of the safe box beside it,
a gap away (half the minimum text size plus the entry rise). A lower plate keeps its size and sits
just above the captions; behind-speaker keeps its box unless the captions reach into it; a
full-screen card still covers the frame, with its content clear of the captions. Content that
cannot fit beside the captions is not drawn rather than drawn over them, and
`validateVisual(visual, { size, captionBox })` reports it. Without `captionBox` nothing changes.
