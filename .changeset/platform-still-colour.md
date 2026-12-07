---
'@reelsmith/platform': patch
---

New pure colour rules shared by encode and analyze: `stillColour(tags)` says how a still reads a
stream's YUV (matrix and range from its ffprobe tags; untagged matrix guessed from the coded
height, untagged range limited; HDR through the reel's BT.2020 → BT.709 approximation), plus
`inputMatrix`, `toBt709Steps` (moved from encode) and `STILL_SCALE_FLAGS`.
