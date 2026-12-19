# 0019: Motion schema additions

**Status:** Accepted (2026-12-18, Nanak).

## Context

The motion upgrade (Phases 0–7) needs a few changes where `packages/schema` is involved. Only the
project lead approves them, and they stay inside v1: optional behaviour only, old plans parse and
check the same.

## Stepped split boards (Phase 2)

A split board that steps through `data.actions` keeps changing on screen, so it does not hide the
speaker the way a still card does. `SPLIT_TOO_LONG` now fires at 20 s (`SPLIT_STEPPED_MAX_MS`)
for a split whose visual `data` is an object with a non-empty `actions` array. Every other split
keeps the 6 s limit and today's hint text.

- **No field was added.** The check reads `data` structurally, so the schema package does not
  import `@reelsmith/viz`.
- **Old plans parse and check the same:** none of them has `actions` on a split, and a split with
  actions was only warned about before, never blocked.

## Layouts (Phase 7)

Three new ways to place a visual. Two are new `VizLayoutSchema` values, `face-circle` and
`top-card`. The third, the B-roll collage, is a new `BrollLayout` value with its own checks (listed
under "Schema changes for the collage" below). All are optional enum values or existing fields:
old plans parse the same and their planId does not change (a test pins the ids of the example
plan and the fixture plans). One check's text changes for old plans: see `BROLL_IGNORED_FIELD`
below.

- **`face-circle`:** the visual fills the top (the board) and the speaker sits in a circle at the
  bottom. Hard cuts in and out, like `split` (hard cut remains the default; a gated morph is
  allowed by ADR 0020 C3), and held back until the hook card ends, like
  `split`. Only 9:16 and 4:5 draw it; on other canvases, or when the captions start less than a
  caption gap below the board, the visual is drawn full-screen. plan_edit (from render's caption
  band) and the render report warn `FACE_CIRCLE_FALLBACK` for the captions case, and such a visual
  counts as full-screen in the talking-head limits, as it does on a canvas with no room for it
  (mcp only; no schema change). Render lifts the
  captions toward the circle but never above the board. Offered on every template that offers `split`, except
  photo, video and math-stage.
- **`top-card`:** a card in the top third, the size of the lower-plate, with the speaker
  full-frame below. When the card would touch the speaker's face it falls back to `lower-plate`,
  and then to `split`. Offered on the 8 templates that offer `lower-plate`.
- **B-roll collage:** 2 to 4 pictures or video clips (`path` plus `extraPaths`, mixed freely) in a
  grid above the captions, on black. The tiles appear one after another, and while `holdMs` runs
  an outline steps from tile to tile. Like other covering layouts, it waits for the hook to end.
  Video tiles (lead's decision, 2026-12-18; no further schema change, the item fields already
  allow clips in `extraPaths`): each clip tile has its own reader, plays from the item's `trimStartMs`
  (cropped around its `focus`) the moment the tile appears, and holds its last frame when the
  clip is shorter than its tile. Clip checks (length, HDR, low resolution) run per tile.

### Schema changes for the collage

All in `packages/schema/src/domain`:

- **`broll.ts`:** `collage` added to `BROLL_LAYOUTS` (so `BrollItemSchema.layout` accepts it) and to
  `BROLL_COVERING_LAYOUTS` (so it waits for the hook, like the other covering layouts).
  `BROLL_PICTURE_COUNTS` gains `collage: { min: 2, max: 4 }`. The comments on `extraPaths`, `holdMs`
  (in a collage: how long the outline rests on each tile; absent, no outline) and the picture
  counts now describe the collage.
- **`analysis-check-broll.ts`, check logic:** `runIssues` skips a collage, because its tiles show
  together, so it never gets `BROLL_RUN_TOO_SHORT`. `BROLL_PICTURE_COUNT` gets a collage hint ("Give
  path and 1 to 3 extraPaths: the pictures show together in a grid."); the sequence and split-top
  hints are unchanged, now kept in a table.
- **`analysis-check-broll.ts`, message text:** the `BROLL_IGNORED_FIELD` warning for `extraPaths`
  now says "only split-top, sequence and collage use" (was "split-top and sequence") and its hint
  names collage; the one for `holdMs` has the hint "add extraPaths to split-top, sequence or
  collage". These are text changes that existing plans which already trigger the warnings will
  see; the code, severity and path stay the same.

These go beyond the literal "add optional fields or enum values" rule: the check logic and the
message text are companions of the new enum value. They need the lead's explicit OK, recorded
here when given.
