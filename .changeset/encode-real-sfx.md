---
'@reelsmith/encode': minor
---

Real CC0 sound effects levelled against the voice. The synthesised blips are replaced by 39 CC0
recordings (Kenney packs and Freesound CC0 sounds, via Barty-Bart/motion-graphics' kit) in whoosh,
swoosh, impact, pop, riser, ui-click, tick and ding; each index entry carries its category,
duration, peak, loudness, licence and source, with per-file proof in `assets/sfx/PROVENANCE.md`
(`sfx:import` rebuilds them). The old ids `whoosh`, `click`, `pop` and `ding` still work. Each
sound's perceived loudness (K-weighted, over its active part) now sits a step under this clip's
voice's short-term loudness around the hit: ui −14 LU, whoosh −12, impact −8, configurable with
`sfxLevels`, never with its peak over the voice's peak; the plan's `gainDb` trims around its −6
default. `AssetLibrary.soundPath` became `sound` (path, category, peak, active loudness). Music tracks gain
`beatStrength`; `hasClearBeat` says whether accents may snap to a track's grid.
