---
'@reelsmith/analyze': patch
---

Analysis stills read the clip's own colour matrix and range (probed once per call) instead of
ffmpeg's default, which ignored BT.709 tags: a BT.709 clip was off by up to 7 levels per channel,
an HDR clip by up to 44; both are now within 1, matching encode's stills. `ProbeFacts` gains
`streamColour`; `createFfmpegStillExtractor` uses the `ffprobe` path from its deps.
