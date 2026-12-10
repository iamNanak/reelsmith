---
'@reelsmith/mcp': patch
---

B-roll files are probed at most four at a time (each is an ffprobe, or a `sips` conversion for a
HEIC), and the render-time probe gets the render's cancel signal, so cancelling stops a long HEIC
conversion.
