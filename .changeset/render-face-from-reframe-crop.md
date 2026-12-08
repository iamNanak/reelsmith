---
'@reelsmith/render': minor
'@reelsmith/encode': minor
---

Captions, head-placed cues and behind-speaker visuals find the speaker's face through encode's
real reframe crop instead of the centre crop.

- encode: `FrameSource.crops()` lists every output frame's crop before any frame streams (the
  same numbers each frame's `crop` carries; undefined for the centre crop). The probe and the
  reframe path are worked out once per source and shared with `frames()`.
- render: the frame port gains the optional `crops()`. The render job reads it before laying out
  the scene, and `sourceToFrameAt` (camera-view.ts) maps each face-track sample through the crop
  of the output frame that shows it (`sourceToCrop`, as the camera and split band already do),
  else through the centre cover-fit as before. `faceSpan` (captions kept off the face),
  `cueBaselineY` (cues placed from the head) and `speakerBoxes` use it. Without crops the output
  is unchanged.
