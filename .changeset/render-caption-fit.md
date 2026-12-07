---
'@reelsmith/render': patch
---

Caption pages are now broken by width with the painter's own measurer (`captionLineFits`, at the
smallest caption size), not by grapheme count alone, so a line never outgrows the safe box and
layout no longer pushes the last word of a line onto a line of its own (seen on Devanagari:
2-line pages drawn as 4 lines). `CAPTION_WORD_SPLIT` now fires only when a word is really cut
mid-word, and names only that word; words that merely move to the next line no longer warn.
The default 9:16 look is byte-identical (pinned hash unchanged).
