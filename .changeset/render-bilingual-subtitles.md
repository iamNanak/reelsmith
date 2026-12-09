---
'@reelsmith/render': minor
---

Bilingual subtitle files. New `translationSubtitlesFor(req)` returns the translation file's cues
(one per `captions.translation` segment that keeps a word, timed like the spoken cues, wrapped at
42 graphemes, never upper-cased) with `SUBTITLE_CUE_LONG` warnings for a segment over 7 s or two
lines; `SUBTITLES_NO_TRANSLATION` without a translation. `subtitlesFor` breaks spoken cues at the
translation's segment boundaries when the plan has one, so both files line up; plans without a
translation give the same cues as before.
