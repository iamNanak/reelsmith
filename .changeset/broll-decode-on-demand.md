---
'@reelsmith/render': patch
---

B-roll pictures are decoded 1.5 s before their window and let go after their last draw (back-to-back
holds included) instead of all before the first frame. 40 distinct 12 MP photos on a 73 s reel now
peak at about 0.85 GB instead of 1.9 GB, with the same frames and render time. A picture that
cannot be decoded mid-render stops the render at its window with its error code.
