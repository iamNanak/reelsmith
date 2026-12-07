---
'@reelsmith/encode': minor
---

Encodes on Windows and Linux. `checkToolchain` picks the H.264 encoder for the OS: VideoToolbox
on macOS, Media Foundation (`h264_mf`) then OpenH264 on Windows, OpenH264 on Linux. It never
picks x264, and it test-encodes three frames to check the encoder really opens. AAC is
AudioToolbox on macOS and FFmpeg's own `aac` elsewhere. `createEncode` checks once and writes
every reel with that pair. `EncodeDeps.os` overrides the OS, and `ToolchainInfo.videoEncoder` /
`audioEncoder` widen to the allowed ids. The free-space check finds the output folder of a
Windows path.
