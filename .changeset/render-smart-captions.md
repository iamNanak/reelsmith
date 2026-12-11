---
'@reelsmith/render': minor
'@reelsmith/mcp': patch
---

Smarter captions, on by default (ported from subtle, MIT): spoken numbers show as numerals
(`five thousand dollars` → `$5,000`, `forty percent` → `40%`, years, decimals, ranges, `₹15,00,000`
and Hindi/Hinglish amounts) and stay one caption unit; each page without a hand-picked emphasis
gets one rule-picked highlight (number, then name, then contrast word, with a reason); pages never
cross a hard cut or (with analyze's `shots.json`) a shot change and prefer to end at a clause; and
a soft scrim goes under a page only where the footage behind it is busy or bright. mcp passes
`shots.json` shot starts to render.
