---
'@reelsmith/render': patch
'@reelsmith/mcp': patch
'@reelsmith/studio': patch
---

Draft preview fixes from the 2026-12-11 Studio QA. Render frees every CanvasKit raster surface
with `dispose()` (`delete()` leaked its pixels into a heap that never shrinks, so after about a
minute of drafts every draft and render failed) and stops a cancelled render before it makes a
painter. The MCP server logs draft crashes with their stack. The Studio places draft windows at
the reply's `startMs` (not `firstFrame / fps`), rejects a window that does not fit its place
instead of re-appending it in a loop, shows a stall at the next window, and keeps a failed
render's error in Export.
