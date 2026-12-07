---
'@reelsmith/render': minor
'@reelsmith/mcp': minor
---

Styles can carry a planning guide for agents (`styles/<id>/GUIDE.md`). render reads it as
`StyleFiles.guide` and `listStyles()` passes it on as `StyleSummary.guide`. The MCP server makes
guides mandatory: the server instructions and the `plan_edit` description say so, `list_assets`,
`analyze` (page 1 only) and `story` send the guide text, and a new `edit_reel` prompt (optional
`clipPath` and `styleId`) starts an edit with the guide loaded. Mural ships the first guide.
