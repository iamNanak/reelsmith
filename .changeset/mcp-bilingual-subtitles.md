---
'@reelsmith/mcp': patch
---

`export_subtitles` gains `translation: true`: it also writes the plan's `captions.translation` as
`take1.<lang>.srt` (one per format) next to `take1.srt`. `SUBTITLES_NO_TRANSLATION` when the plan
has none (nothing written); `SUBTITLE_CUE_LONG` warnings in the reply and `structured.warnings`.
`SubtitleMaker.make` returns `{ files, warnings }` (files carry `lang` on a translation file);
`subtitlePathFor` takes an optional language; `takenReelNames` reads language codes with script
subtags (`take1.hi-Latn.srt`). The bilingual guidance tells agents to export with
`translation: true` after a `show: false` render.
