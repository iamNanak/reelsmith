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
