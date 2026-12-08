---
'@reelsmith/render': minor
'@reelsmith/mcp': patch
---

plan_edit checks data visuals clear of the captions, on the same caption band render lays them
out in, so a visual that would reach into the captions gets OUTSIDE_SAFE_AREA before render.

- render: `Renderer.captionBox(styleId, canvas)` gives a style's caption band (its tallest page,
  from captions.json and the template's design canvas); `defaultCaptionBox(canvas)` gives the band
  of the default caption design.
- mcp: `VisualCatalog.validate` takes `{ canvas, captionBox? }` and the port gains `captionBox`;
  plan_edit passes the plan style's band on each canvas when captions are on. Real mode uses
  render's band, fake mode the default one. On canvases other than 9:16, render may still move
  captions off the speaker's face at render time; plan time checks the unmoved band.
