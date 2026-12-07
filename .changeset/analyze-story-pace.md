---
'@reelsmith/analyze': minor
---

Story mode timing (pure): `paceScript(script, { wpm })` reads a script at a fixed pace (default
160 wpm, 120–220; 250 ms more after a comma, 450 ms after a sentence end or line break; numbers,
years, money and percentages timed as spoken; lone punctuation and emoji joined to the word before;
Devanagari and Hinglish split on spaces), 0.5 s in and 1 s at the end, at most 3 minutes.
`buildStoryAnalysis` and `storyMediaInfo` turn it into an ordinary `Analysis` (no voice segments,
cuts, person mask or face track); `asStoryAnalysis` drops the mask and face track from a
voiceover's analysis. Also exports `scriptLanguage`, `spokenWordCount` and `MAX_CLIP_MS`.
