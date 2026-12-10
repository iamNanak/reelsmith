---
'@reelsmith/analyze': minor
'@reelsmith/encode': minor
'@reelsmith/mcp': minor
---

Long videos (podcasts, webinars, streams up to 3 hours) for the clip finder. analyze accepts sources
up to `MAX_SOURCE_MS` (3 h); past `MAX_CLIP_MS` (180 s, still the reel limit) whisper, VAD and the
shot scan run in 10-minute windows overlapping by 10 s (whisper with no carried context), one chunk
WAV at a time, each chunk saved so a stopped run resumes, words joined across seams without loss or
repeats. Long sources get stills only; masks and the face track are made per clip. encode gains
`cutSpan` (stream copy from a keyframe within 3 s, else a frame-exact re-encode with the OS
encoder). In mcp, `plan_edit` refuses a source over 3 minutes (`SOURCE_TOO_LONG`); `clip_to_plan`
cuts a long source's clip into its own file (a `cut` job), analyses it and plans on it; `find_clips`
skips spans that repeat a picked clip's words and reports them.
