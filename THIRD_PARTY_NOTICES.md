# Third-party notices

Reelsmith is Apache-2.0. Some logic is ported from other open-source projects; each ported file
names its source in its header, adds "Modified by Reelsmith", and the project's notice is kept
here. Sample clip credits are in `tests/golden/ATTRIBUTION.md`.

## Ported code

### talking-head-b-roll (iart.ai b-roll-skills), MIT

- Source: <https://github.com/iart-ai/b-roll-skills> (`talking-head-b-roll`, the `--check` pass
  of `scripts/render.mjs`).
- In Reelsmith: `packages/mcp/src/domain/broll-rhythm.ts` (scene checks: empty, outside,
  overlapping, anchors inside a word; opening and closing on the speaker, speaker-only stretches,
  cover lengths, covers back to back, speaker flicker), rewritten in TypeScript over our types.

```
MIT License

Copyright (c) 2026 iart.ai

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### subtle (0xpratzyy/subtle)

- Source: https://github.com/0xpratzyy/subtle (commit f7cdcf9)
- Licence: MIT
- Ported (logic rewritten in TypeScript, Python not bundled): spoken-number formatting
  (`scripts/spoken_numbers.py`), highlight picking (`scripts/emphasis.py`), the legibility
  measure (`scripts/legibility.py`) and the rule that a caption page never crosses a cut
  (`scripts/group.py`, `scripts/cuts.py`).
- Files: `packages/render/src/domain/spoken-number-lexicon.ts`, `spoken-number-read.ts`,
  `spoken-number-format.ts`, `spoken-numbers.ts`, `caption-emphasis-lexicon.ts`,
  `caption-emphasis-score.ts`, `caption-auto-emphasis.ts`, `caption-backdrop.ts`.

```
MIT License

Copyright (c) 2026 Refs (refs.video)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Talking-head editing (retakes, best takes, voice edges, limits), MIT

Logic ported (rewritten in TypeScript, never verbatim) from these projects; each ported file keeps
the original copyright line and licence text in its header and says how it was modified.

| Project                                                                               | Licence | Copyright                        | Ported into                                                                                                                                                               |
| ------------------------------------------------------------------------------------- | ------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [MakeMyClip/editor](https://github.com/MakeMyClip/editor)                             | MIT     | Copyright (c) 2026 MakeMyClip    | `packages/analyze/src/domain/retakes.ts` (immediate retakes)                                                                                                              |
| [kurbaitaev/ghost-editor](https://github.com/kurbaitaev/ghost-editor)                 | MIT     | Copyright (c) 2026 kurbaitaev    | `packages/analyze/src/domain/take-match.ts`, `best-takes.ts`, `hidden-restarts.ts`, `voice-levels.ts`, `voice-edges.ts`; `packages/mcp/src/domain/talking-head-limits.ts` |
| [mariagorskikh/talking-head-reel](https://github.com/mariagorskikh/talking-head-reel) | MIT     | Copyright (c) 2026 mariagorskikh | take-selection rules in `packages/analyze/src/domain/best-takes.ts` (via Ghost Editor)                                                                                    |
| [kajisho5/ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill)                     | MIT     | Copyright (c) 2026 kajisho5      | per-platform safe-zone fractions in `packages/mcp/src/domain/talking-head-limits.ts`                                                                                      |

The MIT licence text, as it applies to each project above:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without
> restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
> BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Ideas only (no code, text or assets copied)

These projects shaped how the B-roll director thinks; nothing from them is in the repository.

| Project                                                                 | Licence                                 | What we learned                                                                                                                                         |
| ----------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| b-roll-finder (louisedesadeleer), Copyright (c) 2026 Louise de Sadeleer | MIT                                     | Route a line by its meaning; prefer objective receipts and named entities over vibe stock; approve a plan before fetching; opinions stay on the speaker |
| gbro-collage-broll (pyang5166)                                          | MIT                                     | Generation as gates: a metaphor, then a still, then video, each approved                                                                                |
| omni-video-director (mrdainami), Copyright (c) 2026 Dainami AI          | MIT                                     | Show the cost before every paid generation call                                                                                                         |
| erduo-broll-loop-engineering (erduo1998-cell)                           | MIT (its renderers are not usable here) | Timing per beat: lead, sync on the key word, reveal after the revealing word                                                                            |

`engenheirodevideo_get-brolls` is proprietary: only its README was read, and nothing from it is
used.

## Bundled assets

Reelsmith bundles these third-party assets. All are dedicated to the public domain under
CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/): no attribution is required, and
we credit the authors anyway.

### Sound effects (`packages/encode/assets/sfx`)

Taken from the CC0 sound kit in https://github.com/Barty-Bart/motion-graphics
(`skills/sound-effects/sfx`, commit `3d83d987d658601d8a1269eb691622bdcd427335`); only the
sound files were taken, not its code or docs. Per-file licence proof, source pages and
checksums: `packages/encode/assets/sfx/PROVENANCE.md`.

- Kenney (https://kenney.nl): Interface Sounds, Impact Sounds and Digital Audio packs, CC0.
- Freesound (https://freesound.org) sounds marked Creative Commons 0, by: adh.dreaming, BeaconStudio, Breviceps, CVLTIV8R, dave.des, deleted_user_6479820, deraj, DeVern, ethernel0, florianreichelt, Jummit, LegitCheese, LilMati, malle99, MeanRaccoon, Mediasaur, migoreng1, Narjara, peoplearehappy, qubodup, Reitanna, Sadiquecat, SamsterBirdies, Squirrel_404, syntheffects.

### Music

Catalogue tracks are not bundled; they download on demand. Each track's CC0 proof is in
`packages/encode/assets/music/index.json` (`source.licenceProof`).

## Bundled agent skills

### antialgorithm (mankidev), MIT

- Source: <https://github.com/mankidev/antialgorithm> (commit 8e00a8e, 2026-12-13).
- In Reelsmith: `skill-store/antialgorithm/` (SKILL.md, visuals.md, scripts/), copied unchanged and
  offered in the Studio Skills tab. Its scripts need Python; it is optional and not part of
  Reelsmith's runtime.

```
MIT License

Copyright (c) 2026 mankidev

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
