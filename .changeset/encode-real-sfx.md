---
'@reelsmith/encode': minor
---

Real CC0 sound effects levelled against the voice. The synthesised blips are replaced by 39 CC0
recordings (Kenney packs and Freesound CC0 sounds, via Barty-Bart/motion-graphics' kit) in whoosh,
swoosh, impact, pop, riser, ui-click, tick and ding; each index entry carries its category,
duration, peak, loudness, licence and source, with per-file proof in `assets/sfx/PROVENANCE.md`
(`sfx:import` rebuilds them). The old ids `whoosh`, `click`, `pop` and `ding` still work. Each
sound's peak now sits a step under this clip's voice peak (p95 of 50 ms windows over kept words):
ui −14 dB, whoosh −12, impact −8, configurable with `sfxLevels`; the plan's `gainDb` trims around
its −6 default. `AssetLibrary.soundPath` became `sound` (path, category, peak). Music tracks gain
`beatStrength`; `hasClearBeat` says whether accents may snap to a track's grid.
