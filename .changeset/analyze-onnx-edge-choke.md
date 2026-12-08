---
'@reelsmith/analyze': patch
---

ONNX person masks get an edge choke: after the 256x256 model mask is scaled up to the mask size,
a levels step (alpha at or below 80 → 0, at or above 176 → 255, linear between, through ffmpeg's
`lut`) cuts the faint outer tail that let old background show as a 1–2 px fringe (dark on the
hijab edge in talking-head-01, bright against the window in backlit-02). The edge stays soft over a
pixel or two. Apple Vision masks are unchanged. ONNX mask files are about a third smaller.
