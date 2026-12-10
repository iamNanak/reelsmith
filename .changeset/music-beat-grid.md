---
'@reelsmith/clone': minor
'@reelsmith/encode': minor
'@reelsmith/mcp': minor
---

A beat grid for every catalogue track. clone's `measureBeatGrid(pcm, { bpm })` refines a tempo
estimate and finds the first beat with a comb over its onset envelope (pure TS, no model).
`music:beats` measured all 20 processed tracks and wrote `firstBeatMs` into
`assets/music/index.json` (now required); four tempos were corrected (legend-will-rise 100,
trailer-drama 101.34, trepidation 100, raspberry-jam 112.26). encode exports `musicBeatTimes`
(beats in output time for a track placed with `fit` loop or trim), `planMusicBeats` (each beat
with the source time on screen) and `snapToBeat(ms, beats, windowMs = 120)`. mcp's
`MusicTrackInfo` and list_assets carry `firstBeatMs`.
