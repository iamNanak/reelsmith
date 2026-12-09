---
'@reelsmith/schema': minor
---

Bilingual captions (decision 0012): optional `captions.translation: { lang, segments, show? }`.
Each segment is `{ startWord, endWord, text }` (inclusive transcript word range, text up to 120
characters, 1–400 segments); `show: false` keeps the translation for subtitle files only. No
default, so plans without it keep their planId. New exports `CaptionTranslationSchema`,
`CaptionTranslationSegmentSchema`, `CaptionTranslation`, `CaptionTranslationSegment`. New checks
against the analysis: `WORD_OUT_OF_RANGE` and `CAPTION_TRANSLATION_OVERLAP` and
`CAPTION_TRANSLATION_RTL_UNSUPPORTED` (errors), and the warnings `CAPTION_TRANSLATION_CUT`,
`CAPTION_TRANSLATION_PARTLY_CUT`, `CAPTION_TRANSLATION_GAPS`, `CAPTION_TRANSLATION_SPLITS_SPAN`.
