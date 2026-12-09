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

Pop spacing: a `pop` highlight in captions.json, and the plan's `captions.tweaks.pop`, take an
optional `spacing`. `keep` (the default) is unchanged: a popped word's growth is capped so a
quarter of the word gap stays clear. `full` lays words out with room for the full peak (outline
included), so every word reaches it and lines wrap sooner. The tweak beats the preset; on a preset
that does not pop it is `CAPTION_TWEAK_IGNORED`. An unknown value is `CAPTIONS_INVALID`.
