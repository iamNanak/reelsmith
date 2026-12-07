---
'@reelsmith/render': minor
---

Per-style caption look and Lottie text that fits its box. A style may ship `captions.json`
(font from its `fonts/`, size, line height, colours, optional emphasis colour and stroke,
bottom edge, uppercase); it is checked when the style is read (`CAPTIONS_INVALID`,
`FONT_MISSING`) and used per render, with the default look when absent (frames unchanged).
The caption font is tried first, then bundled Noto Latin, Devanagari and Emoji. Filled slot
text now shrinks (size and line height only, never up) to fit box text's `sz[0]` or the
binder's `x-reelsmith.fitWidthPx`, down to `minSizePx` (default half, never under 77 px);
text still too wide warns `CUE_TEXT_OVERFLOW`. `listStyles` keeps a broken style with a
`problem` instead of dropping it. `RenderDeps.createPainter` takes `PainterFonts`, and
`LayerPainter` gains `measureCueText`.
