---
'@reelsmith/render': minor
---

Captions and data visuals no longer overlap. The visual pass passes viz a `captionBox` (the box
around every caption page on this canvas, new optional `VisualFrameRequest` field), and captions
are now the top layer: footage, cue, behind-speaker visuals, speaker, other visuals, captions.
A full-screen card no longer dims the captions. Reels without visuals are unchanged.
