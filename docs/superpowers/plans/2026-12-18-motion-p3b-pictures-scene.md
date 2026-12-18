# Motion Phase 3B: object pictures and the `scene` template — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** List-style visuals can show a cut-out picture per item (a PNG/JPG/WebP file, a Lucide icon or an emoji), and a new `scene` template lets the agent build a small diagram from 1–6 pieces (icon, emoji, text, number, arrow, line) that appear on spoken words, laid out by the engine on a 3×3 grid.

**Architecture:** One shared `pictureSlot` accepts a file path or a glyph ref (`icon:` / `emoji:`, from Phase 3A) and `pictureItems` draws it; files draw as `image` items with a new `fit: 'contain'` so a cut-out keeps its shape. Three list templates gain an optional picture per item. `scene` is a new viz template: pure placement (cells, `nextTo`) and checks in domain files, a frame function that shows each piece from its word with its own named entrance. An optional `anchorChecks` hook on templates lets `scene` check piece words against the visual's anchor, as actions are checked today.

**Tech Stack:** TypeScript strict, zod 4, vitest, CanvasKit (render adapter).

**Spec:** `~/reelsmith-paused/plans/motion-master-plan.md` Phase 3, items #11 and #21. Phase 3A plan (glyphs, entrances): `docs/superpowers/plans/2026-12-18-motion-p3a-icons-emoji-entrances.md`.

## Global Constraints

- Never edit `packages/schema` or `docs/progress.md`. No `pnpm check`, golden or e2e (one run at the end by the master). Targeted vitest runs inside each TDD loop are fine.
- **Absent = today:** a visual without the new fields draws byte-identically; `packages/viz/test/proof/absent-snapshot.test.ts` passes unchanged; never regenerate its JSON.
- Code standards: functions ≤ 40 lines, files ≤ 300 lines, named exports only, domain pure (no `node:`), max 3 params (use an object).
- Template rules (`.claude/skills/add-visual-template/SKILL.md`): text only via `textBlock`, ≥ `ctx.minTextPx`; everything inside the safe area; colours `accent | neutral | text | background | #rrggbbaa`; one item in `accent` at a time; no overshoot outside named `pop`/`bounce`; no random motion; lines draw on with `trim`.
- Glyph grammar (from 3A): `icon:<lucide-name>` or `emoji:<emoji|hex>`; use `parseGlyph`, `glyphItems`, `entranceSlot`, `ENTRANCE_NAMES`, `stepStartMs` — do not re-implement them.
- Shared files, small edits only: `styles/mural/GUIDE.md` (short pointer lines only, no trims; cap becomes 35 000 on main), `skills/reelsmith-visuals/SKILL.md`, `packages/viz/README.md`, `packages/viz/src/index.ts`, `templates/catalog.ts` + `catalog.test.ts`, `packages/mcp/src/domain/visual-issues.ts`.

## Review Focus

1. **A picture that is not cut out** (a JPEG photo with no alpha) still draws whole and undistorted inside its box (`fit: 'contain'`), never stretched (Task 1 render test).
2. **Glyph refs in `image` fields must not hit the file checks**: `plan_edit` must not report `VISUAL_IMAGE_PATH` for `"icon:rocket"` (Task 1 mcp test).
3. **Scene pieces whose word is cut or outside the anchor**: outside → error `PIECE_OUTSIDE_ANCHOR`; a cut word → the piece shows from the next shown word (stepStartMs behaviour), never never-shows silently without a test (Task 5/6 tests).
4. **`nextTo` chains and cycles** (`a nextTo b`, `b nextTo a`): error, no infinite loop (Task 5 test).
5. **Arrow between two pieces in the same row/column vs diagonal**: the arrow starts and ends outside both pieces' glyph boxes and stays inside the grid (Task 6 test).

---

### Task 1: Shared picture slot and contained images

**Files:**

- Create: `packages/viz/src/domain/picture.ts`, `picture.test.ts`
- Modify: `packages/viz/src/domain/display-list.ts` (`DisplayImage.fit?: 'contain'`), `packages/render/src/adapters/canvaskit-display-items.adapter.ts` (+ its test), `packages/viz/test/proof/display-list-svg.ts`, `packages/mcp/src/domain/visual-issues.ts` (+ test), `packages/viz/src/index.ts`

**Interfaces:**

- Produces: `type Picture = { kind: 'file'; path: string } | Glyph`; `pictureSlot` (zod string → `Picture`; glyph refs via `parseGlyph` with its error messages; anything else must pass today's `imagePathSlot` rule (`.jpg/.jpeg/.png/.webp`), error `picture must be a .png, .jpg or .webp file path, "icon:<name>" (find_icon) or "emoji:<emoji>"`); no `.optional()` (added at use sites); `pictureItems(picture: Picture, place: { box: Box; color: DisplayColor; opacity?: number }): DisplayItem[]` — file → one `image` item `{ ref: path, ...box, fit: 'contain' }`; glyph → `glyphItems`.
- `fit: 'contain'` (render): draw the whole picture scaled by `min(w/pw, h/ph)`, centred in the box, alpha kept. Absent `fit` and absent `cover` = today's stretch.
- mcp `imagePaths` (visual-issues.ts) skips string values starting with `icon:` or `emoji:`.

- [ ] **Step 1: Failing tests**: `pictureSlot.parse('/u/a/cup.png')` → `{kind:'file',path:'/u/a/cup.png'}`; `'icon:rocket'` → icon glyph; `'emoji:🔥'` → emoji glyph; `'cup.gif'` fails with the message above; `pictureItems(file, {box:{x:0,y:0,width:100,height:50},color:'text'})` → one image with `fit:'contain'`. Render adapter: a 20×10 red image drawn with `fit:'contain'` into a 40×40 box paints rows 10–29 and leaves rows 0–9 untouched (pixel check like the existing adapter tests). mcp: `visualImageIssues` on a plan whose visual data holds `image: 'icon:rocket'` and `items: [{ image: 'emoji:🔥' }]` returns `[]`.
- [ ] **Step 2: Run** each test file → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS, plus `test/proof/absent-snapshot.test.ts`.
- [ ] **Step 5: Commit** `feat(viz,render,mcp): picture slot for files and glyphs; images can fit contained`.

### Task 2: `versus` sides take a picture

**Files:** `packages/viz/src/templates/versus/slots.schema.ts`, the side layout file(s) (`versus-sides.ts` / `versus-board.ts`), `versus` tests; proof case in `test/proof/proof-visuals-p2.ts` (or a new `proof-visuals-p3.ts`).

**Interfaces:** Consumes `pictureSlot`, `pictureItems` (Task 1). Produces `VersusSide.image?: Picture`.

- [ ] **Step 1: Failing tests**: with `left.image` and `right.image` set (one file, one `icon:`), each side draws its picture above its label, inside that side's card box, square side `≤ min(card width × 0.5, card height × 0.35)`; the label and value move down and still fit (no `TOO_DENSE`/`TEXT_TOO_LONG`) on 9:16, 16:9 and 1:1 for every supported layout; the picture shows with its side (same opacity/progress as the side's label); without images the frame equals today's (absent snapshot).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** versus tests, `test/contract/templates.contract.test.ts`, `test/proof/absent-snapshot.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(viz): versus sides take a picture`.

### Task 3: `comparison-bars` items take a picture

**Files:** `packages/viz/src/templates/comparison-bars/slots.schema.ts`, `bars-layout.ts` / `board-frame.ts`, tests, proof case.

**Interfaces:** `ComparisonBarsItem.image?: Picture`.

- [ ] **Step 1: Failing tests**: an item with `image` draws a square picture of side = its label row height × 1.4 (capped by the row pitch) left of its label, and the label shifts right by side + gap; bars keep their length scale; the picture appears with its bar (bar reveal/action timing) and fades with it; a 5-item board with pictures on all items still validates on 9:16/16:9/1:1; absent = today.
- [ ] **Steps 2–5** as Task 2. Commit `feat(viz): comparison-bars items take a picture`.

### Task 4: `short-list` items take a picture

**Files:** `packages/viz/src/templates/short-list/slots.schema.ts`, `list-layout.ts`, `list-actions.ts`, `board-parts.ts`, tests, proof case.

**Interfaces:** `items` accepts `string | { text: slotText(28); image?: Picture }` (`z.union`), normalised once to `{ text, image? }` for layout; action targets stay `"1"`, `"2"`…; text-based logic (pill, swapped text, widest text) uses `.text`.

- [ ] **Step 1: Failing tests**: `items: ['A', { text: 'B', image: 'emoji:🔥' }]` validates; the picture is a square of side = the row's text line height × 1.3, left of the row text, text shifted right; reveals/accent behave as today for both forms; plain-string items give today's frames (absent snapshot); every canvas × layout validates with 4 pictured items.
- [ ] **Steps 2–5** as Task 2. Commit `feat(viz): short-list items take a picture`.

### Task 5: `scene` slots, placement and checks

**Files:**

- Create: `packages/viz/src/templates/scene/slots.schema.ts`, `scene-place.ts`, `scene-checks.ts`, tests `scene-place.test.ts`, `scene-checks.test.ts`
- Modify: `packages/viz/src/domain/template.ts` (`anchorChecks` hook), `packages/viz/src/application/validate-visual.ts` (call it), tests.

**Interfaces:**

- `TemplateSpec.anchorChecks?: (data: D, anchor: WordAnchor) => VizIssue[]`; `VisualTemplate.anchorChecks?: (data: unknown, anchor: WordAnchor) => VizIssue[]` (parses data first; `[]` when it does not parse); `validateVisual` adds them next to `visualStepChecks`.
- Slots (exact):
  - `SceneCell = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'`
  - `Piece = strictObject({ id?: string (1–16, [a-z0-9-]), kind: 'icon'|'emoji'|'text'|'number'|'arrow'|'line', value?: string (≤ 28), atWord?: int ≥ 0, entrance?: entranceSlot, place?: SceneCell | strictObject({ nextTo: id, side?: 'left'|'right'|'above'|'below' }) , from?: id, to?: id })`
  - `SceneSlots = strictObject({ title: titleSlot, pieces: array(Piece).min(1).max(12) })` (6 is enforced by the check, so the agent gets `TOO_DENSE`).
- Value rules (check, errors at `data.pieces.N.value`): icon → `value` is a Lucide name or `icon:<name>` (normalise, validate with `parseGlyph`); emoji → an emoji or `emoji:<…>`; text → 1–28 chars; number → ≤ 12 chars with at least one digit; arrow/line → no value, `from` and `to` required, no `place`; every other kind → `place` required, no `from`/`to`.
- `placePieces(pieces): { cells: Map<number, SceneCell>; issues: VizIssue[] }` in `scene-place.ts`: cells resolve directly or through `nextTo` (side default `right`; neighbour on the 3×3 grid). Codes (all `error`, path `data.pieces.N(.place)`): `PIECE_ID_DUPLICATE`, `PIECE_TARGET_UNKNOWN` (nextTo/from/to names no piece), `PIECE_PLACE_CYCLE` (nextTo chain loops), `PIECE_OFF_GRID` (neighbour outside the grid), `PIECES_OVERLAP` (two pieces resolve to one cell; message names both).
- `sceneChecks(data)` = value rules + `placePieces` issues + `TOO_DENSE` when more than 6 pieces (message `A scene holds at most 6 pieces; this one has N`, hint `Split it into two scenes or drop pieces.`). `sceneAnchorChecks(data, anchor)`: a piece `atWord` outside the anchor → `PIECE_OUTSIDE_ANCHOR` (error, path `data.pieces.N.atWord`).

- [ ] **Step 1: Failing tests** for each code above (one case each), plus: `nextTo` chain `a@center, b nextTo a (right), c nextTo b (above)` → b=`right`, c=`top-right`; `side: 'left'` from `left` → `PIECE_OFF_GRID`; `a nextTo b, b nextTo a` → `PIECE_PLACE_CYCLE` (and returns); 6 pieces OK, 7 → `TOO_DENSE`; icon `value: 'rocket'` and `'icon:rocket'` both OK, `'rocket-ship'` → error with closest names; `validateVisual` reports `PIECE_OUTSIDE_ANCHOR` through the hook.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS (+ `validate-visual.test.ts`, `entrance.contract.test.ts`).
- [ ] **Step 5: Commit** `feat(viz): scene pieces, grid placement and checks`.

### Task 6: `scene` frames and registration

**Files:**

- Create: `packages/viz/src/templates/scene/scene.template.ts`, `scene-pieces.ts`, `scene-arrows.ts`, `index.ts`, `scene.test.ts`
- Modify: `templates/catalog.ts`, `templates/catalog.test.ts`, `packages/viz/README.md` (templates table row), a proof case.

**Interfaces:** Consumes Task 5's slots, `placePieces`, `sceneChecks`, `sceneAnchorChecks`; `glyphItems`, `applyEntrance`, `entranceMs`, `stepStartMs`, `textBlock`.

- Template: `id: 'scene'`, layouts `['full-screen', 'split']`, `check: sceneChecks`, `anchorChecks: sceneAnchorChecks`, summary ending `Data: title?, pieces (1–6: { id?, kind: icon|emoji|text|number|arrow|line, value, atWord?, entrance?, place: cell or { nextTo, side? }, from/to for arrow|line })`. Example: a 3-piece scene (icon `user` at `left`, icon `indian-rupee` at `right`, an `arrow` from the first to the second, the second on a later word).
- Grid: title (if any) on top through the shared title layout; the 3×3 grid fills the rest of `ctx.box`; cell = (w/3, h/3).
- Piece drawing: icon/emoji square side `0.7 × min(cellW, cellH)`, centred; text `textBlock` (maxWidth cellW × 0.9, ≤ 2 lines, `ctx.bodyPx`); number `textBlock` with the display font at the largest size ≤ `cellH × 0.45` that fits. Colours: the newest shown piece (not arrows/lines) is `accent`, all others `text` (one accent).
- Timing: a piece with `atWord` shows from `stepStartMs({ atWord, … }, motion.spoken, motion.beatsMs)`; without `atWord`, from 0. Before that it draws nothing. Its entrance: `piece.entrance` ?? (`pop` for icon/emoji, `fade` for text, `count-up` for number, `draw-on` for arrow/line), applied with `applyEntrance` over `entranceMs(name, durationMs)` from its start, box = its cell (arrow: the box spanning both cells). A word that is never shown → the piece shows from 0 (documented in the summary test).
- Arrow/line: straight from the `from` piece's cell centre towards the `to` cell centre, both ends pulled in by `0.4 × min(cellW, cellH)` so they clear the pieces; stroke `text`, width `max(4, minTextPx × 0.12)`, cap/join round; arrow adds a two-stroke head at the end (length `0.12 × min(cellW, cellH)`, ±30°); draw-on via `trim`.

- [ ] **Step 1: Failing tests** (`scene.test.ts`, using `test/support/frames.ts`): the example validates on every canvas × layout; before a piece's word the piece is absent, after its entrance it is present at its cell centre; arrows draw on (`trim.end` grows 0→1); arrow end points lie outside both pieces' glyph squares and inside the grid for a same-row pair and a diagonal pair; only one non-connector item is `accent`; `entrance: 'slide-left'` on one piece changes only that piece's items mid-entrance; a number with `count-up` shows its final text at settle.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**, register in `catalog.ts`, add `'scene'` to `catalog.test.ts`'s list, README row, proof case (9:16 and 16:9). **Step 4: Run** scene tests, `catalog.test.ts`, `test/contract/templates.contract.test.ts`, `entrance.contract.test.ts`, absent snapshot → PASS.
- [ ] **Step 5: Commit** `feat(viz): scene template builds a small diagram piece by piece`.

### Task 7: Agent docs and changeset

**Files:** `skills/reelsmith-visuals/SKILL.md` (scene section: when to use, pieces, cells, nextTo, arrows, one idea per scene, use find_icon; pictures on list items: a transparent PNG on this computer (the user's own or one get_broll saved), or `icon:`/`emoji:`; a photo without transparency draws whole inside its box), `styles/mural/GUIDE.md` (≤ 2 pointer lines, no trims), `packages/viz/README.md` (`pictureSlot`/`pictureItems`, `anchorChecks`), `docs/decisions/0003-package-apis.md` (viz: pictureSlot, pictureItems, DisplayImage.fit, anchorChecks, scene; render: fit contain; mcp: glyph refs skip file checks), `.changeset/motion-p3b.md` (viz minor, render minor, mcp patch).

- [ ] **Step 1**: write the docs; check every claim against the code (codes, cell names, defaults).
- [ ] **Step 2**: `pnpm --filter @reelsmith/mcp exec vitest run test/tools/list-assets.test.ts test/tools/style-guide.test.ts` (the GUIDE size test may fail until the master's cap commit is on main — report the number).
- [ ] **Step 3: Commit** `docs: object pictures and the scene template for agents`.

## Order

Task 1 first. Then Tasks 2, 3, 4 and 5 in parallel (2–4 need Task 1; 5 does not). Task 6 after 5. Task 7 last. Final whole-branch review, one fix wave, then rebase on local main and land on the master's go.
