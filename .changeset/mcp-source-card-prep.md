---
'@reelsmith/mcp': minor
---

`plan_edit` prepares `source-card` visuals before checking and saving the plan: it writes
`imageSize` from the screenshot's probe, and for each quote without `boxes` it reads the
screenshot's text once (Apple Vision, decoded at most 4096×16384) and fills the boxes of the
quoted lines. Boxes the agent wrote are kept. A quote still without boxes gets a
`SOURCE_TEXT_NOT_FOUND` warning, with a hint: pass boxes by hand when this computer cannot read
the screenshot's text (Windows, Linux, or no Vision helper), or quote at least 3 words.
`PlanEditDeps` gains an optional `broll` (`findText`), which `services.broll` already satisfies.
