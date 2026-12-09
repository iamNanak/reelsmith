---
'@reelsmith/render': minor
---

Caption presets draw their looks. Treatments `none`, `soft`, `strong`, `outline` and `box` (an
opaque rounded plate per line or per page), and highlights `none`, `colour`, `box` (a pill behind
the spoken word), `karaoke`, `pop` (a fixed scale curve timed from the first frame that shows the
word), `reveal` (words appear as they are said, in their final places) and `keyword` (the plan's
emphasis words in colour or on a pill). Caption regions reserve room for every plate, pill and pop
the look can draw. A style without presets renders exactly as before.

New exports for style checks: `readLineMetrics` (a font's hhea ascender and |descender| in em)
and `CAPTION_FONT_BOUND_EM` (`{ ascent: 1.5, descent: 0.3 }`, the caption font bound the caption
band assumes).
