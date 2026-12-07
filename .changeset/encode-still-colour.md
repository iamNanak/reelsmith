---
'@reelsmith/encode': patch
---

`grabFrames` stills (the `look` tool) now read each stream's own colour matrix and range instead
of ffmpeg's `auto`, in both the seek and the last-frame paths, and HDR sources go through the
same approximation as the reel. An untagged HD clip was off by up to 7 levels per channel and an
HDR clip by up to 41; both are now within 1. `ProbeFacts.video` gains `colorRange`. The matrix
rule and BT.709 conversion steps now come from `@reelsmith/platform`.
