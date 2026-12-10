---
'@reelsmith/render': minor
'@reelsmith/mcp': patch
---

render exports `builtInBrollTransitions()` (and the `BrollTransitionSummary` type): the
transitions of the built-in B-roll look (`none`, `fade`) that a style without broll.json uses.
mcp's list_assets shows them for such a style instead of its own copy, which had drifted (it
listed only `fade`). B-roll file errors in plan_edit and render now use their own wording
("B-roll picture", "move the picture to ~/Pictures") instead of rewording the clip messages.
