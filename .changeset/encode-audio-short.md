---
'@reelsmith/encode': patch
---

A reel's audio now always lasts exactly as long as its video when the source audio ends before
the kept frames do (a `-c copy` cut often leaves it a few ms short). Each kept span of speech is
padded with silence to its exact sample count (`apad=whole_len`), so the render no longer fails
`OUTPUT_INVALID` with "audio lasts … ms but video … ms", and a cut that keeps only a tail with no
audio gets a silent track instead of failing. Loudness is unchanged: EBU R128 gating ignores the
padded silence.
