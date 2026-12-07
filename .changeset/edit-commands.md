---
'@reelsmith/edit': minor
---

First edit commands (P2-6). `EditCommand` (`apply`/`undo` on an `EditPlan`, both pure and
re-validated with `parseEditPlan`, plus a plain-word `description`) with factories addressed by
stable ids: `addCut`, `removeCut`, `retimeCut`, `setCaptionsEnabled`, `setCaptionEmphasis`,
`setCaptionOverride`, `clearCaptionOverride`, `swapStyle`, `setStyleSlot`, `clearStyleSlot`,
`addVisual`, `removeVisual`, `updateVisual`, `addCameraMove`, `removeCameraMove`, `addSfx`,
`removeSfx`, `setMusic`, `clearMusic`, `setGrade`, `clearGrade`, `setCanvases`. `buildComposite`
makes one undoable step from several commands. `EditHistory` gives apply, undo, redo and
entries, and with an `analysis` rejects edits that `checkPlanAgainstAnalysis` finds errors in.
New issue codes: `ITEM_NOT_FOUND`, `NO_CHANGE`, `PLAN_CHANGED`, `EMPTY_EDIT`, `NOTHING_TO_UNDO`,
`NOTHING_TO_REDO`.
