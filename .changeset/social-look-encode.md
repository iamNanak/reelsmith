---
'@reelsmith/encode': minor
---

Auto colour: `SourceFramesRequest.autoColour { strength }` measures sampled keyframes and adds a
subtle white balance, exposure, contrast and saturation correction (`colorchannelmixer` + `curves`)
before the grade. Off by default; the filter graph is unchanged without it.
