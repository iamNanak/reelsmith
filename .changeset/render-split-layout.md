---
'@reelsmith/render': minor
---

Split screen: the `Surface` port gains `drawFrameBand(frame, { srcY, destY, height })` (footage
rows copied opaque and unscaled; napi uses dirty-rect `putImageData`). During a split visual the
footage pass clears the frame and draws the speaker's band in the bottom half, aimed so the median
face sits 40% down it; the speaker cut-out, behind-speaker visuals and cues are skipped, and
report `cueEvents` leave the hidden frames out. New warnings: `SPLIT_CANVAS_FALLBACK`,
`SPLIT_PANEL_EMPTY`, `CUE_IN_SPLIT`, and `FACE_TRACK_MISSING` when the band has no face to aim at.
