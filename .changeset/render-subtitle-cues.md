---
'@reelsmith/render': minor
---

Subtitle cues and SRT/WebVTT formatting: `buildSubtitleCues` groups timeline words into cues (2 lines
of 42 graphemes, 7 s, frame-aligned, never upper-cased) and `formatSrt`/`formatVtt` write them.
