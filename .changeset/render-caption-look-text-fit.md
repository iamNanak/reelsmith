---
'@reelsmith/render': minor
---

Per-style caption look and Lottie text that fits its box. A style may ship `captions.json`
(font from its `fonts/`, size, line height, colours, optional emphasis colour and stroke,
bottom edge, uppercase) in its design pixels; it is checked on the style's design canvas when
the style is read (`CAPTIONS_INVALID`, `FONT_MISSING`), becomes the style's `CaptionDesign`
and is scaled onto each canvas, with the default design when absent (frames unchanged). The
caption font is tried first, then bundled Noto Latin, Devanagari and Emoji. Filled slot text
now shrinks (size and line height only, never up) to fit box text's `sz[0]` or the binder's
`x-reelsmith.fitWidthPx`, down to `minSizePx` (default half, never under 4% of the design
height); text still too wide warns `CUE_TEXT_OVERFLOW`. `listStyles` (the registry's new
`catalog()`) keeps a broken style with a `problem` instead of dropping it; `summaries()` is
unchanged. The painter options gain `captionFont`, and `LayerPainter` gains `measureCueText`.
