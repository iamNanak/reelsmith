---
'@reelsmith/render': minor
---

A bundled font library: 36 OFL/Apache-2.0 families (80 static faces, 13.4 MiB) in
`assets/fonts/library/`, listed in `library/index.json` (checked by a zod schema) with a pinned
source and sha256 for every file in `assets/fonts/SOURCES.md`. Every render registers the library
in CanvasKit under the real family names ('Inter', 'Bebas Neue', 'Mukta', …), after the style's
own `fonts/` families, which win for a family both have; the Noto chain still follows every
family for Devanagari and emoji. Data-visual text now draws the family it names (viz's Inter
800/600 no longer falls back to Noto Sans Bold), at the nearest bundled weight, so CanvasKit never
fakes a weight a family lacks. New `createFontLibrary({ stylesDir, fontsDir? })` lists families
and weights and resolves a (family, weight) to the nearest bundled weight, with FONT_UNKNOWN and a
did-you-mean for an unknown family. `FontProvider` gains `libraryIndex()` (FONT_INDEX_INVALID)
and `libraryFont()` (FONT_MISSING). New dependency: `zod` ^4.6.7 (MIT; already in the workspace).
