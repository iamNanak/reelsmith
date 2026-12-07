---
'@reelsmith/schema': minor
---

Caption dictionary: optional `captions.replace: [{ from, to }]` (up to 50 rules; `from` is 1–6
transcript words, matched case-insensitively with edge punctuation ignored; `to` is visible
text). `buildTimeline` applies it to the kept words (longest match wins, no overlaps, never
across a cut word, a per-word override on any word of the span wins): the span's first word
shows `to` plus the last word's trailing punctuation, and the other words get the new optional
`TimelineWord.joinedTo`. New exports `CaptionReplaceSchema`, `applyReplacements`,
`replaceRuleKey`, `replaceWordKey`. New checks: `DUPLICATE_REPLACE` (error) and the warnings
`REPLACE_NO_MATCH`, `REPLACE_SKIPPED_OVERRIDE`, `REPLACE_OVERLAP`. Plans without `replace` parse
and render exactly as before.
