---
'@reelsmith/schema': minor
---

Split screen: visual `layout: 'split'` (the visual in the top half, the speaker below, hard cuts
on its words). `splitRow(size, captionTop?)` gives the row the halves meet at (960 on 9:16, 540 on
1:1; undefined on other canvases or when captions sit in the top half), `splitActiveRange(window,
exitByMs?)` the exact output time a split is on, and `SPLIT_SEAM_PX` the seam height. New
warnings: `SPLIT_TOO_SHORT` (under 1 s), `SPLIT_TOO_LONG` (over 6 s), `SPLIT_OVERLAP`,
`CAMERA_IN_SPLIT` and `SPLIT_CANVAS`.
