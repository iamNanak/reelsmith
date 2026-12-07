---
'@reelsmith/encode': patch
---

Clips whose audio runs past their video, with a cut that keeps the tail:

- No more false `MASK_SHORT`. The mask is compared with the video's own frames on the grid
  (`min(last kept frame, video frames)`), not with the analysis duration. The padding is
  unchanged.
- `openSourceFrames` holds the last video frame (`tpad` clone) for kept frames past the video's
  end, with or without a mask. Before, without a mask, the stream stopped early.
- A source that still ends early fails with `INPUT_CORRUPT`, not `ABORTED`.
- The video length comes from the stream duration, else the Matroska `DURATION` tag, else (only
  when the stream has neither a duration nor `nb_frames`) an `ffprobe -count_packets` count
  converted to the grid, which is an estimate. `VideoFacts.durationMs` is now the stream's own
  length; it no longer falls back to the container duration (callers already did that).
