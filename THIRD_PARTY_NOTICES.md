# Third-party notices

Reelsmith ports logic (never code verbatim, always rewritten in TypeScript) from these projects.
Each ported file keeps the original copyright line and licence text in its header and says how it
was modified.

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
