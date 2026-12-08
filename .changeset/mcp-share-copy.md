---
'@reelsmith/mcp': minor
---

Render makes a share copy under 28 MB beside each canvas file that is bigger ("take1 share.mp4",
"take1 16x9 (2) share.mp4"). The result says which file to share (`shareOutputPath`, the reel
itself when it is small enough); share warnings join the render's warnings and never fail it.
New reels never take a name next to an old share copy, a cancel removes the share `.part`, and
the free-space check counts 28 MB per canvas.
