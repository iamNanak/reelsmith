# Motion Phase 7: layouts (face-circle, top-card, collage) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three new optional layouts: viz `face-circle` (board on top, speaker in a circle at the bottom), viz `top-card` (card in the top third, speaker full-frame under it) and B-roll `collage` (2–4 pictures in a grid, appearing in turn).

**Architecture:** The schema only grows two enum values on `VizLayoutSchema` and one on `BROLL_LAYOUTS` (ADR 0019, accepted). viz owns the geometry (`faceCircleGeometry`, the top-card plate) and draws the boards; render reuses what exists: the speaker placement and fallback chain for `top-card`, a new small pass that draws the frame cropped round the face into a rounded `drawImage` for `face-circle`, and the B-roll placement/draw path with multiple tiles for `collage`. Absent the new values, every byte of output is unchanged.

**Tech Stack:** TypeScript strict, zod (schema), vitest, Skia via the existing `Surface` port.

**Spec:** `~/reelsmith-paused/plans/motion-master-plan.md` Phase 7 (line ~206) and its "Safety rules"; mockup cards 8–10 in `~/Desktop/Reelsmith-Motion-Concepts.html`; `docs/decisions/0019-motion-schema-additions.md`.

## Global Constraints

- Schema: optional growth only (ADR 0001). No defaults in the plan schema (a default changes every planId). Nothing else in `packages/schema` beyond these three values and the B-roll constants for `collage`.
- **Absent = today:** with no `face-circle`, `top-card` or `collage` in a plan, frame output is byte-identical. Never regenerate `packages/viz/test/proof/absent-snapshot.json`.
- Warnings never block a render; only an unrenderable plan is an error.
- No platform-only code paths in render (Mac/Windows/Linux parity).
- Values never overshoot; no new named entrance. Agents never author motion.
- Functions ≤ 40 lines, files ≤ 300 lines, named exports only, ports and adapters (`.claude/skills/code-standards/SKILL.md`).
- No `pnpm check`, golden or e2e in this phase: targeted `pnpm --filter <pkg> test <file>` runs and `pnpm typecheck` (the pre-commit hook runs typecheck, format, lint, deps) only. Never edit `docs/progress.md`.
- Shared files, small edits only: `styles/mural/GUIDE.md` (cap 33 500 bytes, now 33 479: trim before adding), `skills/reelsmith-visuals/SKILL.md`, `packages/viz/README.md`, `packages/mcp/src/adapters/tools/plan-edit.tool.ts`.

## Decisions made here (flag at review)

1. **Collage is still pictures only.** Today a run (`extraPaths`) rejects video (`BROLL_VIDEO_IN_RUN`); several videos decoding at once is new decode work and a speed risk. Video tiles are a follow-up.
2. **Collage tiles = pictures given** (2–4), so "fewer files than tiles" cannot happen. The outline on the active tile is opt-in through the existing `holdMs` (no new field): with `holdMs`, after the last tile appears the outline steps tile to tile, `holdMs` each; without it, no outline.
3. **face-circle cuts in and out hard, like split** (same active range, no entrance on content), because the backdrop replaces the footage; a fade would show black.
4. **face-circle circle content** = the frame cropped round the face, drawn with `drawImage` (rounded to a circle, white ring). The frame's alpha is the person mask, so with a mask the speaker is cut out over viz's disc; without one it is a plain circle crop. No new `Surface` method.
5. **top-card** uses lower-plate's size (42 % of the safe box) at the top of the visual area; when it would touch the face it falls back to `lower-plate` (which may in turn fall back to split, as today). Offered on the 8 templates that offer `lower-plate`.
6. **face-circle** is offered on every template that offers `split` except `photo`, `video` (full-bleed media) and `math-stage` (its own white stage page). 9:16 and 4:5 only; elsewhere, or with captions in the top half, it is drawn full-screen (like split's `layoutOn`).

## Review Focus

1. A 16:9 / 1:1 / 4:3 canvas with a `face-circle` visual: drawn full-screen, no circle, no caption lift, a warning (`FACE_CIRCLE_CANVAS_FALLBACK`) — Task 3 and Task 5 tests.
2. No face track with `face-circle`: the circle shows a centred upper-frame crop and the render warns (`FACE_CIRCLE_FACE_UNKNOWN`) — Task 5 test.
3. `top-card` when the speaker's face is high in the frame: never drawn over the face; falls back to `lower-plate` with `VISUAL_LAYOUT_FALLBACK` "top-card → lower-plate" — Task 4 test.
4. Captions during `face-circle` sit between the board and the circle (lifted above the circle, on a pill) and never over the face — Task 5 test.
5. A collage with mixed aspect ratios (one tall, one wide picture) cover-crops each tile, nothing spills outside its tile — Task 6 test.

---

### Task 1: Schema viz layouts, ADR, changeset

**Files:**

- Modify: `packages/schema/src/domain/viz-spec.ts`
- Test: `packages/schema/src/domain/viz-spec.test.ts` (create if absent)
- Modify: `docs/decisions/0019-motion-schema-additions.md` (replace "Later additions" with a "Layouts (Phase 7)" section)
- Create: `.changeset/motion-p7-layouts.md` (`@reelsmith/schema`, `@reelsmith/viz`, `@reelsmith/render`, `@reelsmith/mcp`: minor)

**Interfaces:**

- Produces: `VizLayoutSchema = z.enum(['full-screen', 'lower-plate', 'behind-speaker', 'split', 'face-circle', 'top-card'])`; `VizLayout` (viz) widens automatically.

- [ ] **Step 1: Failing test** `viz layouts accept face-circle and top-card`: `VizLayoutSchema.parse('face-circle')` and `'top-card'` succeed; `'circle'` fails. Plus `old plans parse unchanged`: if a fixture-parsing test exists (search `tests/golden` fixtures in schema tests), run it; else parse each `tests/golden/**/plan*.json` with `EditPlanSchema` and assert `success`.
- [ ] **Step 2:** `pnpm --filter @reelsmith/schema test viz-spec` → FAIL.
- [ ] **Step 3:** Add the two values; extend the doc comment: `face-circle` (board top, speaker circle bottom, hard cuts, 9:16 and 4:5, else full-screen) and `top-card` (card in the top third, speaker full-frame; falls back to lower-plate when it would touch the face).
- [ ] **Step 4:** Test passes; `pnpm typecheck` passes (fix any exhaustive `Record<VizLayout, …>` by adding entries that behave like the closest layout: face-circle → split, top-card → lower-plate; list them in the report).
- [ ] **Step 5:** ADR section: what each of the three layouts does, that all are optional enum values (old plans parse and check the same), collage = stills only, outline through `holdMs`, and which templates offer each. Changeset text: one paragraph per package.
- [ ] **Step 6: Commit** `feat(schema): face-circle and top-card viz layouts (ADR 0019)`.

### Task 2: viz top-card

**Files:**

- Modify: `packages/viz/src/domain/safe-area.ts` (`plateBox`, `contentBox`)
- Modify: `packages/viz/src/application/speaker-placement.ts`
- Modify: the 8 templates offering `lower-plate` (before-after, build-up-table, countdown, hype-meter, key-word, progress-ring, short-list, stat-counter — check the list by grep; add `'top-card'` after `'lower-plate'`)
- Modify: `packages/viz/src/templates/catalog.test.ts` only if it pins layouts
- Test: `packages/viz/src/domain/safe-area.test.ts`, `packages/viz/src/application/speaker-placement.test.ts` (or the face-clearance test file that covers it)

**Interfaces:**

- Produces: `plateBox('top-card', size, captionBox)` = `{ x: area.x, y: area.y, width: area.width, height }` with the same height rule as lower-plate (`LOWER_PLATE_SHARE`), `area = visualArea(size, captionBox)`. `contentBox('top-card', …)` = that plate inset like lower-plate. `speakerPlacement` returns `{ noRoom: true }` for a top-card whose usual plate overlaps any face box grown by `captionGapPx`, and `undefined` when clear.

- [ ] **Step 1: Failing tests:** `top-card plate sits at the top of the visual area` (1080×1920, no captions: `y === safeBox.y`, height equals lower-plate's); `top-card plate moves below captions placed at the top`; `top-card over the face has no room` (faceBox at y 200–500 on 1080×1920 → `noRoom`); `top-card clear of the face keeps its place` (faceBox at y 900–1200 → `undefined`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. The plate backdrop is already drawn from `plateBox` in `visual-frame.ts`; check the top-card plate gets it. Keep `VISUAL_UNDER_APP_UI` active for top-card (it is not top-anchored by design).
- [ ] **Step 4:** Add `'top-card'` to the templates; run `pnpm --filter @reelsmith/viz test` for the touched tests plus `test/contract/templates.contract.test.ts` and `speaker-clearance.contract.test.ts` → PASS. Absent snapshot test still passes.
- [ ] **Step 5: Commit** `feat(viz): top-card layout`.

### Task 3: viz face-circle

**Files:**

- Create: `packages/viz/src/domain/face-circle.ts` (geometry, pure)
- Modify: `packages/viz/src/domain/safe-area.ts` (`layoutOn`, `allowedArea`, `contentBox`)
- Modify: `packages/viz/src/application/visual-frame.ts` (backdrop and hard cut), `packages/viz/src/domain/app-ui.ts` (`TOP_ANCHORED` += face-circle)
- Modify: `packages/viz/src/index.ts` (export `faceCircleGeometry`, `FaceCircleGeometry`)
- Modify: templates offering `split`, except photo, video, math-stage: add `'face-circle'`
- Test: `packages/viz/src/domain/face-circle.test.ts`, `packages/viz/src/application/visual-frame.test.ts` (or nearest existing)

**Interfaces:**

- Produces:
  ```ts
  export interface FaceCircleGeometry {
    readonly circle: Box; // the circle's bounding square, whole pixels
    readonly boardBottom: number; // board content ends here (y, px)
  }
  /** Undefined where the layout cannot be drawn: canvas aspect > 0.85, or captions whose top is above half the height. */
  export function faceCircleGeometry(
    size: CanvasSize,
    captionTopY?: number,
  ): FaceCircleGeometry | undefined;
  ```
  Values: diameter `d = round(0.38 * width)`; circle bottom at `round(0.92 * height)`; `x = round((width - d) / 2)`; `boardBottom = circle.y - round(0.13 * height)`. On 1080×1920: d 410, circle y 1356, boardBottom 1106.
- `layoutOn('face-circle', size, captionBox)` → `'full-screen'` when geometry is undefined, else `'face-circle'`.
- `contentBox`/`allowedArea('face-circle')` = `{ ...safeBox, height: boardBottom - safe.y }`.

- [ ] **Step 1: Failing tests:** geometry values above on 1080×1920 and 1080×1350; undefined on 1920×1080, 1080×1080, 1440×1080; undefined with `captionTopY = 500` on 1080×1920. `face-circle content box ends at boardBottom`. `face-circle frame draws an opaque backdrop over the whole frame and a disc under the circle` (display list: first item a full-frame opaque rect, an item covering `circle` with `radius = d/2`). `face-circle cuts hard`: opacity is 1 on the first active frame and the frame before the active range is empty (mirror the split test). `face-circle on 16:9 draws like full-screen`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Backdrop = theme background, opaque (as split's top half), with a soft `rect.gradient` if a theme value exists for it, else plain; disc = theme surface/plate colour so a masked speaker sits on it. Hard cut: wherever `visual-frame.ts`/`motion.ts` test `layout === 'split'` for `hardCut` and "no entrance", include `face-circle` (one helper `cutsHard(layout)`).
- [ ] **Step 4:** Add `'face-circle'` to templates; run touched tests + `templates.contract.test.ts`, `split-frame.contract.test.ts`, `caption-clearance.contract.test.ts` → PASS (fix the contract test only where it hard-codes split-only rules that must also cover face-circle; never loosen a rule).
- [ ] **Step 5: Commit** `feat(viz): face-circle layout`.

### Task 4: render top-card fallback

**Files:**

- Modify: `packages/render/src/application/speaker-setup.ts` (`PLACED` += `top-card`, `face-circle`)
- Modify: `packages/render/src/application/visual-fallbacks.ts`
- Test: `packages/render/src/application/visual-fallbacks.test.ts`, `speaker-setup.test.ts`

**Interfaces:**

- Consumes: viz `speakerPlacement` noRoom for top-card (Task 2).
- Produces: `settleFallbacks` turns a `noRoom` top-card into `lower-plate` and probes again; a lower-plate with no room becomes split / full-screen exactly as today. `VisualFallback.to` widens to `'lower-plate' | 'split' | 'full-screen'`; one fallback entry per visual, with its final layout (`"id" (top-card → lower-plate)` or `(top-card → split)`).

- [ ] **Step 1: Failing tests:** `top-card over the face falls back to lower-plate` (fake frames: noRoom for top-card, room for lower-plate → layout lower-plate, issue message contains `top-card → lower-plate`); `top-card with no room anywhere becomes split` (noRoom both → split + split candidate); `top-card clear of the face is unchanged`; speaker-setup gives `faceBox` to top-card and face-circle visuals.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (keep each function ≤ 40 lines; `asLayout(item, layout)` generalises `asSplit`). **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(render): top-card falls back to lower-plate off the face`.

### Task 5: render face-circle

**Files:**

- Create: `packages/render/src/application/face-circle-setup.ts` (windows and crop, pure apart from types)
- Create: `packages/render/src/application/passes/face-circle-pass.ts`
- Modify: `packages/render/src/application/passes/layer-pass.ts` (`PassContext.faceCircle?`), `frame-passes.ts` (context + pass order: right after `visuals.front`), `frame-pass-types.ts`, `passes/footage-passes.ts`, `passes/overlay-passes.ts`, `render-scene.ts` (or wherever splits are set up per canvas) for the issues
- Test: `face-circle-setup.test.ts`, `passes/face-circle-pass.test.ts`, extend `overlay-passes.test.ts`, `footage-passes.test.ts`

**Interfaces:**

- Consumes: `faceCircleGeometry` (viz), `splitActiveRange` (schema), `ScheduledVisual.faceBox` (Task 4).
- Produces:

  ```ts
  export interface FaceCircleWindow {
    readonly range: TimeRange;          // splitActiveRange(window, exitByMs)
    readonly circle: Rect;              // canvas px, from faceCircleGeometry
    readonly crop: Rect;                // canvas px square round the face, before the camera view
  }
  export function faceCircleWindows(visuals: readonly ScheduledVisual[], frame: Size, captionTopY: number | undefined): { windows: FaceCircleWindow[]; issues: PlanIssue[] };
  // PassContext
  readonly faceCircle?: { readonly circle: Rect; readonly src: Rect }; // src in frame px (crop through ctx.view)
  ```

  Crop: side `2.4 × faceBox.height`, centred on the face's centre x and `faceBox.y + 0.6 × faceBox.height`, clamped inside the frame (shrink if needed). No faceBox: side `0.6 × width`, centre `(0.5 W, 0.4 H)`, and one warning `FACE_CIRCLE_FACE_UNKNOWN` ("…the circle shows the upper middle of the frame"; hint: analyze again with face tracking). Canvas without geometry: no windows and one warning `FACE_CIRCLE_CANVAS_FALLBACK` (hint: "face-circle works on 9:16 and 4:5"). `src` maps the crop through `ctx.view` (`view.x + p.x * view.width / W`, same for y); no view = identity.

- [ ] **Step 1: Failing tests:** windows and crop for a face at known box (exact rect); clamping at the frame edge; no faceBox → centred crop + `FACE_CIRCLE_FACE_UNKNOWN`; 1920×1080 → no windows + `FACE_CIRCLE_CANVAS_FALLBACK`; captions in the top half → no windows. Pass: with `ctx.faceCircle` the pass calls `drawImage` once with `image` = the frame, `src`, `dest = circle`, `radiusPx = circle.width / 2`, `border { color: '#ffffff', widthPx: round(0.012 × W) }`, `opacity 1`, `reuseKey: 'face-circle'`; without it, no call. FootagePass clears and SpeakerPass skips while `faceCircle` is set; back cues hidden (`overlay-passes.ts` line ~39 condition); captions use the pill path and lift to `circle.y` (pass `circle.y` where `stage?.headTopY` is used).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Context: `contextFor` adds `faceCircle` when a window covers `atMs` (and no split is on); without face-circle visuals the context is exactly as before (no key). The window list is computed once per canvas after the caption box is known (same place `splitWindows` is).
- [ ] **Step 4:** PASS; `pnpm --filter @reelsmith/render test` for the touched files plus `frame-passes.test.ts`, `render-caption-clearance.test.ts`.
- [ ] **Step 5: Commit** `feat(render): face-circle draws the speaker in a circle under the board`.

### Task 6: B-roll collage (schema constants, checks, placement, drawing)

**Files:**

- Modify: `packages/schema/src/domain/broll.ts` (`BROLL_LAYOUTS` += `'collage'`, `BROLL_COVERING_LAYOUTS` += `'collage'`, `BROLL_PICTURE_COUNTS.collage = { min: 2, max: 4 }`, comments on `extraPaths`/`holdMs`), `packages/schema/src/domain/analysis-check-broll.ts` (hint texts name collage; `runIssues` skips collage), tests beside them
- Create: `packages/render/src/domain/collage-layout.ts` (grid + tile timing, pure)
- Modify: `packages/render/src/application/broll-place.ts` (`PlacedBroll.tiles?`, `collagePlacement`, `placeOne` case), `validate-broll.ts` (`placementOn`), `broll-render.ts` (`wantedArt` per tile box), `passes/broll-pass.ts` (`FILLS_FRAME` += collage; draw tiles), `passes/broll-draws.ts` (tile draws)
- Modify: any other `BrollLayout` switch that typecheck flags (e.g. `packages/encode` interchange): treat collage like `sequence`
- Test: `collage-layout.test.ts`, `broll-place.test.ts`, `broll-pass.test.ts`, `analysis-check-broll.test.ts`, `validate-broll.test.ts`

**Interfaces:**

- Produces:

  ```ts
  export interface CollageTile { readonly box: Rect; readonly appearMs: number } // appearMs from item start
  export function collageGrid(area: Rect, count: 2 | 3 | 4, gapPx: number): Rect[];
  export function collageTiles(area: Rect, count: 2|3|4, windowMs: number, gapPx: number): CollageTile[];
  export function collageMotionAt(tile: CollageTile, sinceStartMs: number): { opacity: number; scale: number };
  export function activeTileAt(tiles: readonly CollageTile[], holdMs: number | undefined, sinceStartMs: number): number | undefined;
  // PlacedBroll
  readonly tiles?: { readonly sources: readonly string[]; readonly cells: readonly CollageTile[]; readonly holdMs?: number };
  ```

  Grid: 4 → 2×2; 2 or 3 → one column when `area.width < area.height`, else one row; equal cells, `gapPx` between and around. Area = `sequenceArea` (above low captions). `gapPx = round(0.02 × width)`. Appear: tile k at `Math.round(k × min(400, 0.4 × windowMs / (count − 1)))`; motion 300 ms, opacity 0→1, scale 0.9→1, ease-out, never past 1. Outline: only with `holdMs`; from the last tile's appear + 300 ms, index `floor(t / holdMs) % count`; drawn as the tile's `border` in the style card frame colour and width. Backdrop: black over the frame (`backdrop: 'black'`, covers at rest → `coversFrame`). Tiles: `mode: 'cover'`, `radiusPx` = style card radius scaled; each tile cover-crops its own picture (`coverSource`), clipped to its cell.

- [ ] **Step 1: Failing tests:** schema: `collage` parses; 1 picture → `BROLL_PICTURE_COUNT` error naming "2–4"; 5 → error; video in a collage → `BROLL_VIDEO_IN_RUN` (render validate); collage waits for the hook (`brollWaitsForHook('collage') === true`). Grid: exact cells for 2, 3, 4 on a 1080×1500 area and a 1920×900 area; appear times for a 2 000 ms window with 4 tiles (appear = `Math.round(k × stagger)` → 0, 267, 533, 800); motion never above 1; outline undefined without holdMs and cycling with holdMs 800. Draw: mixed aspect (a 400×1200 and a 1600×900 fake picture) → each draw's `dest` inside its cell and `src` keeps the cell's aspect.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement schema constants and checks, then `collage-layout.ts`, then placement/draws/art. Keep `broll-place.ts` and `broll-pass.ts` under 300 lines (move collage placement into `collage-layout.ts` or a new `broll-collage.ts` if needed).
- [ ] **Step 4:** PASS; run `pnpm --filter @reelsmith/schema test`, render broll tests (`broll-*.test.ts`, `render-broll-run.test.ts`), `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(broll): collage layout, 2–4 pictures in a grid (ADR 0019)`.

### Task 7: agent-facing checks and docs

**Files:**

- Modify: `packages/mcp/src/domain/reel-windows.ts` (`CUTAWAY_LAYOUTS` += face-circle), `packages/mcp/src/domain/auto-motion-camera.ts` (skip face-circle like split), `packages/mcp/src/application/check-broll.ts` (face-circle → `'split'` kind), tests beside them
- Modify: `packages/mcp/src/adapters/tools/plan-edit.tool.ts`, `revise.tool.ts` (one clause each: the two viz layouts; collage in the B-roll layout list and its extraPaths rule)
- Modify: `skills/reelsmith-visuals/SKILL.md`, `skills/reelsmith-broll/SKILL.md`, `styles/mural/GUIDE.md` (≤ 33 500 bytes after: trim an equal amount first), `packages/viz/README.md` (layout table rows)

- [ ] **Step 1: Failing tests:** face-circle counts as a cutaway in the talking-head limits; auto_motion adds no camera move inside a face-circle visual; check-broll classifies face-circle as split.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS; `wc -c styles/mural/GUIDE.md` ≤ 33 500; the mcp tool-description tests (if any pin text) updated.
- [ ] **Step 5: Commit** `docs(mcp): face-circle, top-card and collage for agents`.

### Task 8: video tiles in collage (Nanak, 2026-12-18)

Decision (Nanak via the master session): collage takes video tiles in this phase; mixed pictures and videos must work. Replaces plan decision 1 ("stills only").

**Files:**

- Modify: `packages/render/src/application/validate-broll-runs.ts` (no `BROLL_VIDEO_IN_RUN` for collage; split-top/sequence unchanged), `validate-broll.ts` (clip checks — length, HDR, low-res — per collage tile, measured against the tile)
- Modify: `packages/render/src/application/broll-render.ts` (`tileArt`: per tile `WantedArt` with `trimStartMs` and `focus` from the item, `range.startMs = item start + tile appearMs`, end = the item's draw-range end)
- Modify: `packages/render/src/application/passes/broll-collage-draws.ts` (a tile whose opacity is 0 is not drawn and needs no art; a clip tile uses `reuseKey` = its art key)
- Modify: `packages/schema/src/domain/broll.ts` comments only if they say collage is pictures-only; `docs/decisions/0019-motion-schema-additions.md` (collage: pictures and video clips)
- Modify docs: `plan-edit.tool.ts`, `revise.tool.ts`, `skills/reelsmith-broll/SKILL.md`, `styles/mural/GUIDE.md` (one short pointer at most; also restore the "deflation twist" sample script removed in Task 7 — cap is now 35 000 bytes), `packages/viz/README.md` if it mentions collage
- Test: `collage-layout.test.ts` (timing), `broll-render` / art-plan unit test, `test/render-broll-run.test.ts` (integration: a collage of 2 short videos decodes and draws; plus a held collage), `validate-broll.test.ts`

**Interfaces:**

- Consumes: Task 6's `collageTiles`/`CollageTile` (`appearMs` from item start), `PlacedBroll.tiles { sources, cells, holdMs? }`, the existing per-clip path (`WantedArt.trimStartMs`/`focus` → `ArtPlan.clip` → `ClipArt`, one reader per art key; a clip shorter than its range holds its last frame).
- Produces: a clip tile's first frame on screen = clip time `trimStartMs` at the moment the tile appears; each tile has its own reader keyed by its art key (`id`, `id#1`, …).

- [ ] **Step 1: Failing tests:** timing: tile k's clip range starts at `start + appearMs_k` (4 tiles, 2 000 ms window → +0, +267, +533, +800). Validation: a collage with one video and one picture has no `BROLL_VIDEO_IN_RUN`; split-top/sequence with a video still get it, message byte-identical. Draw: tile with opacity 0 asks no art. Integration (render-broll-run.test.ts style, real decoder): collage of 2 short generated videos renders every frame without "no picture loaded", tiles show different frames over time, and a clip shorter than its tile holds its last frame.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS (focused render + schema B-roll tests, `pnpm typecheck`).
- [ ] **Step 5:** Measure: time the integration render with 2 and 4 video tiles vs the same with pictures; write the numbers and any decode-speed concern (target: a 30 s clip renders in under 3 minutes on an M1 Air; up to 4 clip readers run at once) in the report.
- [ ] **Step 6: Commit** `feat(broll): video tiles in collage`, then docs commit.
