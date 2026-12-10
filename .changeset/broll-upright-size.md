---
'@reelsmith/encode': patch
---

B-roll probe reports a picture's upright size: a JPEG's EXIF orientation 5–8 swaps width and
height, as the decoder does, so `BROLL_LOW_RES` and the decode size use the size that is drawn.
A rotated HEIC's cached PNG is now turned upright with `sips` (it was cached sideways); cache
names change so old sideways PNGs are not reused.
