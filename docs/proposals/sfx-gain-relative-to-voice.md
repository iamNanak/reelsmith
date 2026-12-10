# Proposal: say in the schema that `audio.sfx[].gainDb` is a trim on the voice-matched level

For the schema lead. No schema change was made; encode reads the field differently now.

## What changed

encode used to play a sound at `gainDb` on the raw file. With the CC0 kit it levels every sound
against the clip's voice by perceived loudness (K-weighted, the sound's active part against the
voice's 3 s short-term loudness around the hit): ui sounds 14 LU, whooshes 12 LU and impacts 8 LU
under it. `gainDb` is now a trim on that level, centred on the schema's
default of −6: −6 plays at the role's level, −9 three dB under it, 0 six dB over it. Sounds from an
index without peaks (a user's own asset folder) still play at `gainDb` as before.

## Proposed (optional fields only, within v1)

1. Doc comment on `SfxSchema.gainDb`: "Trim on the level encode sets under the voice; −6 (default)
   is that level."
2. Optional `audio.sfxLevels?: { ui?: number; whoosh?: number; impact?: number }` (−30…0 dB under
   the voice), so a plan can ask for louder or quieter effects without encode options. Today the
   steps are an encode request option (`sfxLevels`) with Ghost Editor's defaults.

Neither is needed for current plans to work; both make the meaning visible to agents.
