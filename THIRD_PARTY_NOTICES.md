# Third-party notices

Reelsmith is Apache-2.0. Parts of it are ported from the projects below; each ported file keeps
the original copyright line and says "Modified by Reelsmith" in its header.

## subtle (0xpratzyy/subtle)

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
