---
name: ffmpeg-graph
description: Use when building or changing FFmpeg commands in packages/encode.
---

# ffmpeg-graph

Status: stub.

- Always build graphs with `FilterGraphBuilder`, never raw string concatenation.
- Loudness: −14 LUFS integrated, −1 dBTP peak (loudnorm). Ducking: sidechaincompress, music 10–14 dB under speech.
- Encoder per OS: VideoToolbox (Mac), Media Foundation/NVENC/QSV (Windows), OpenH264 fallback. Never libx264 in the default bundle.
