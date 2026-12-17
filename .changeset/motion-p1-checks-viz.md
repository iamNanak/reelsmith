---
'@reelsmith/viz': patch
---

`VISUAL_UNDER_APP_UI` (reported in `plan_edit`) checks only the text of full-screen or
lower-plate visuals that reach the top bar (the top 15%) on 9:16. A visual with an entrance never
fades out slower than it came in, so it leaves cleanly.
