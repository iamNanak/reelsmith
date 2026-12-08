---
'@reelsmith/encode': minor
---

Source frames are read off the main thread. `openSourceFrames` now takes ffmpeg's frames from the
runner's new `spawnFrames` (a worker thread cuts stdout into frames, at most 4 ahead), so ffmpeg
keeps decoding while render composites instead of stalling on the ~64 KB pipe buffer. The frames,
their order, crops, tail padding and error codes are unchanged. encode's process port mirrors
`spawnFrames` (`FrameReading`); any runner passed to `createEncode` must provide it, as
`@reelsmith/platform`'s does. The unused `fixedSizeFrames` helper is removed.

ffmpeg output that ends mid-frame is now a classified error instead of an unclassified throw:
a failed exit gives the same classified error as on a frame boundary, and a clean exit gives
`INPUT_CORRUPT` "The clip ended mid-frame."
