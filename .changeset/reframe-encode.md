---
'@reelsmith/encode': minor
---

The plan's `reframe` in encode. `openSourceFrames` and `encodeSourceReel` take
`reframe?: 'face' | 'center'` (absent = `face`, the same graph as before). `center` always takes
the fixed centre crop and frames carry no `crop`. In `face` mode, a canvas that crops the source
with no usable face track keeps the centre crop and warns `REFRAME_NO_FACE_TRACK` (new
`SourceWarningCode`). Source mode (`encodeSourceReel`, no render pass) now takes `faceTrackPath`
and follows the face with the same crop path and FFmpeg expression as frame mode; its `onWarning`
gets `SourceReelWarning` (`AudioWarning | SourceWarning`).
