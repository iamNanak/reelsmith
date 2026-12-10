---
'@reelsmith/mcp': minor
'@reelsmith/encode': minor
'@reelsmith/render': minor
---

`export_project` writes a finished render as an editable project beside the reel: FCPXML 1.10
(Final Cut Pro, DaVinci Resolve) and Premiere XML (xmeml 4) with the source clip cut into the kept
spans on track 1 at the reel's canvas size and exact frame rate, a graphics-only overlay
(ProRes 4444 with alpha) on track 2, and the SRT. encode adds `openOverlayEncoder` and the pure
`projectFiles` (writers ported from MakeMyClip/editor, MIT); render adds the `graphicsOnly`
render option and a transparent napi surface. New dev dependency: @xmldom/xmldom 0.9.12 (MIT,
encode tests only).
