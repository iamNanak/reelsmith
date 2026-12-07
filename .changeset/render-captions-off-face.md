---
'@reelsmith/render': patch
---

Captions keep off the speaker's face on canvases other than 9:16. A portrait clip cover-fitted
to 16:9 shows only its middle band, so the face fills the frame and the usual caption band (the
bottom of the canvas safe box) can land on the mouth. When the render has a face track
(`faceTrackPath`), the face band over the clip (10th-percentile top to 90th-percentile bottom)
is mapped through the same cover fit; if it overlaps the captions they move just below it when
the safe box has room, else just above it, else they stay put. Captions stay fixed for the whole
render. Without a face track the captions stay at the bottom of the canvas safe box, as on 9:16.
9:16 is unchanged.
