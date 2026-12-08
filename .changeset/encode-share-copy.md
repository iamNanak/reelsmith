---
'@reelsmith/encode': minor
---

`makeShareCopy({ reelPath, sharePath })`: when a finished reel is over 28,000,000 bytes, writes
a copy under that size for chat apps and mail. The video is re-encoded with the machine's encoder
at the bitrate that fits (one retry lower if the encoder overshoots); the audio is copied as
mixed. Too long, still too big or a failed encode come back as warnings
(`SHARE_COPY_TOO_LONG`, `SHARE_COPY_TOO_BIG`, `SHARE_COPY_FAILED`); only a cancel is an error.
`ProbeFacts.sizeBytes` reads the file size from ffprobe's format.
