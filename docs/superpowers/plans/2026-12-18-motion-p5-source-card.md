# Motion Phase 5: `source-card` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `source-card` visual: a page screenshot the user's agent saved, shown as a card that slowly zooms to the quoted sentence(s) and sweeps a marker over them as the speaker says them.

**Architecture:** viz gets a pure template (`packages/viz/src/templates/source-card/`) whose data holds the image path, its pixel size, and 1–3 quotes, each with boxes (fractions of the image, one per text line). A pure camera module maps image fractions to screen pixels with the same `cover` maths render already uses, so the template can draw marker rects exactly over the image. mcp's `plan_edit` fills the two things an agent cannot know before the plan is saved: `imageSize` (from the existing `BrollProbe`) and, on macOS, missing `boxes` (Apple Vision text via the existing `BrollLibrary.findText`, matched to the quote text). The saved plan then carries the boxes, so Windows and Linux render the same pixels from the same plan.

**Tech Stack:** TypeScript strict, zod, vitest. No new dependency.

**Spec:** `~/reelsmith-paused/plans/motion-master-plan.md`, "Phase 5: Source card (#6, #7)"; user decisions in `~/reelsmith-paused/MOTION-HANDOFF.md` (no playwright; the agent's own browser or the user supplies the PNG).

## Global Constraints

- No new dependency. Reelsmith never fetches the page itself.
- Functions ≤ 40 lines, files ≤ 300 lines, named exports only, domain does no I/O (`.claude/skills/code-standards/SKILL.md`). `packages/mcp/src/application/plan-edit.ts` is at 272 lines: new logic goes in a new file, plan-edit gets only the call.
- Never edit `packages/schema` or `docs/progress.md`. Visual `data` is free-form in the schema, so no schema change is needed.
- Template rules from `.claude/skills/add-visual-template/SKILL.md`: text only through `textBlock`, never below `ctx.minTextPx`; everything inside the safe area; colours only `accent`, `neutral`, `text`, `background` or `#rrggbbaa`; one item in `accent`; `easedProgress` for data motion; no overshoot, no random motion.
- Marker colour is the literal `MARKER` (`#facc1566`) exported from `receipt-card/spoken-marks.ts`: reuse it, don't redefine it.
- `styles/mural/GUIDE.md` cap is 33 500 bytes and it is 33 479 now: trim at least as many bytes as you add.
- No `pnpm check`, golden or e2e in this phase (one run after Phases 3, 5, 7). Run only the targeted vitest files named below.

## Review Focus

1. **Landscape desktop screenshot on 9:16.** A 1440×900 page must not be cropped to its middle third: the card's height follows the image's aspect (Task 2 test `landscape page keeps its full width`).
2. **Very tall full-page screenshot (1290×12000).** The camera must show the quoted region, not the top of the page, and `findText` must decode it at a bounded size (Task 2 `tall page opens on the quote`, Task 4 `decodes tall images at a capped size`).
3. **Quote text that Vision splits or misreads** (hyphenated line ends, curly vs straight quotes, one OCR typo). Matching tolerates ≥ 80 % of quote words in order (Task 3 `tolerates one misread word`, `matches across a line break`).
4. **Not macOS, or text not found.** The card still renders (no sweep, gentle zoom on the top of the page) and plan_edit warns `SOURCE_TEXT_NOT_FOUND` with a hint to pass `boxes` (Task 4 `no finder warns and keeps the card`).
5. **Agent-supplied boxes must never be overwritten** by the finder, so a plan written on Windows renders identically on macOS (Task 4 `keeps boxes the agent wrote`).

---

## File Structure

| File                                                                                   | Responsibility                                                               |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `packages/viz/src/templates/source-card/slots.schema.ts`                               | `SourceCardSlots` zod schema, `SourceCardData`, `FractionBox`                |
| `packages/viz/src/templates/source-card/camera.ts`                                     | Pure maths: card box, fit zoom, `cover` for a focus, image-fraction → screen |
| `packages/viz/src/templates/source-card/sweep.ts`                                      | When each quote's sweep starts and how far each line is marked               |
| `packages/viz/src/templates/source-card/source-card.template.ts`                       | `frame`: card image, marker rects, source pill, `SOURCE_TEXT_SMALL`          |
| `packages/viz/src/templates/source-card/index.ts`                                      | `registerTemplate(sourceCardTemplate)`                                       |
| `packages/viz/src/templates/source-card/*.test.ts`                                     | Tests per file                                                               |
| `packages/mcp/src/domain/source-text-match.ts`                                         | Pure: quote text + Vision lines → boxes                                      |
| `packages/mcp/src/application/source-card-prep.ts`                                     | Fills `imageSize` and missing `boxes` on a plan; returns warnings            |
| `packages/mcp/src/application/plan-edit.ts`                                            | One call to the prep before `checkedPlan`                                    |
| `styles/mural/GUIDE.md`, `skills/reelsmith-visuals/SKILL.md`, `packages/viz/README.md` | Agent guidance and the templates row                                         |

---

### Task 1: Slots and camera maths

**Files:**

- Create: `packages/viz/src/templates/source-card/slots.schema.ts`, `camera.ts`, `camera.test.ts`

**Interfaces:**

- Produces:
  - `FractionBox = { x: number; y: number; width: number; height: number }` (0–1 of the image, top left origin).
  - `SourceCardSlots` (zod) and `SourceCardData`:
    - `image`: `imagePathSlot('image must be a .jpg, .jpeg, .png or .webp file path')` (from `domain/slots.ts`).
    - `imageSize?: { width: int 1..20000, height: int 1..100000 }` — written by plan_edit; agents leave it out.
    - `source?: slotText(40)` — site shown under the card, e.g. `"reuters.com"`.
    - `page?: 'light' | 'dark'` (default light).
    - `quotes`: 1–3 of `{ text: slotText(240), atWord?: int ≥ 0, boxes?: FractionBox[] (1–6) }`. Errors: `'a source card needs 1–3 quotes'`; a box with `x + width > 1` or `y + height > 1` → `'a box must stay inside the screenshot (x + width ≤ 1, y + height ≤ 1)'`.
  - `cardBox(area: Box, image: { width: number; height: number }): Box` — full `area` width, height `min(area.height × 0.8, width × image.height / image.width)`, centred vertically in `area`. Task 2 passes an `area` that already leaves room for the source pill below.
  - `fitZoom(card: Box, image: Size, region: FractionBox): number` — zoom so the region's width fills 90 % of the card width and its height ≤ 70 % of the card height; clamped to `[1, MAX_ZOOM]`, `MAX_ZOOM = 3`.
  - `coverFor(card: Box, image: Size, focus: { x: number; y: number }, zoom: number): ImageCover` — the `cover` that puts image point `focus` (fractions) at the card centre, clamped so the crop never leaves the picture.
  - `toScreen(card: Box, image: Size, cover: ImageCover, point: { x: number; y: number }): { x: number; y: number }`.

The `cover` maths (mirror `ImageCover` in `packages/viz/src/domain/display-list.ts:98` and confirm against the render adapter `packages/render/src/adapters/canvaskit-item-effects.adapter.ts`; if render differs, render wins and the formula here changes):

```
s0 = max(card.w / W, card.h / H)            // object-fit: cover
s  = s0 * zoom
cw = card.w / s,  ch = card.h / s           // crop size in image px
ox = cover.x * (W - cw),  oy = cover.y * (H - ch)
screen = (card.x + (px - ox) * s, card.y + (py - oy) * s)
coverFor: ox = clamp(fx*W - cw/2, 0, W - cw); x = W - cw > 0 ? ox / (W - cw) : 0.5   (same for y)
```

When `imageSize` is absent (proof cases, contract example) use the card's own aspect as the image size.

- [ ] **Step 1: Write the failing tests** in `camera.test.ts`:
  - `coverFor centres the focus`: card `{0,0,1000,1000}`, image 2000×4000, focus `{0.5, 0.5}`, zoom 1 → `toScreen(...focus px)` equals `{500, 500}` ±0.5.
  - `coverFor clamps at the top edge`: focus `{0.5, 0}` → `cover.y === 0`.
  - `fitZoom fills 90% of the width`: card 1000×1000, image 1000×1000, region width 0.45 → `2`; region width 0.1 → `3` (clamped).
  - `cardBox keeps a landscape page whole`: area 1080×1700, image 1440×900 → height `1080 × 900 / 1440 = 675`.
  - `cardBox caps a tall page`: area 1080×1700, image 1290×12000 → height `1360`.
  - Schema: a box `{x:0.8,y:0,width:0.3,height:0.1}` fails with the message above; 4 quotes fail.
- [ ] **Step 2: Run** `pnpm vitest run --project unit packages/viz/src/templates/source-card/camera.test.ts` — FAIL (module not found).
- [ ] **Step 3: Implement** `slots.schema.ts` and `camera.ts` with the signatures above.
- [ ] **Step 4: Run** the same command — PASS.
- [ ] **Step 5: Commit** `feat(viz): source-card slots and camera maths`.

---

### Task 2: Template frame, sweep and registration

**Files:**

- Create: `sweep.ts`, `sweep.test.ts`, `source-card.template.ts`, `source-card.test.ts`, `index.ts` (all in `packages/viz/src/templates/source-card/`)
- Modify: `packages/viz/src/templates/catalog.ts` (import), `packages/viz/README.md` (templates row), `packages/viz/test/proof/proof-visuals.ts` (two cases: light article 9:16, dark landscape 16:9)

**Interfaces:**

- Consumes: Task 1 exports; `matchSpoken` from `domain/quote-match.ts`; `MARKER` from `../receipt-card/spoken-marks.js`; `easedProgress` from `domain/motion.ts`.
- Produces:
  - `sweepStartMs(quote: Quote, motion: Motion): number` — `atWord` → that spoken word's (`motion.spoken[].i === atWord`) `startMs`; else the earliest `startMs` of `matchSpoken(cardWords(quote.text), motion.spoken)`; else `motion.settleMs`. Quote k > 0 without either starts `SWEEP_GAP_MS = 400` after quote k−1 ends.
  - `sweepMs(quote: Quote, motion: Motion): number` — matched span (first match start → last match end) clamped to `[400, 1200] × lines`; unmatched `600 × lines` (lines = `boxes.length`).
  - `lineShown(quote, motion, line: number): number` (0..1) — the sweep split across lines by each box's width share, left to right, line after line.
  - `sourceCardTemplate` with `id: 'source-card'`, `layouts: ['full-screen', 'split']`, summary: `'A screenshot of a real web page the agent saved, zooming slowly to the quoted sentence and marking it as it is spoken. Data: image, quotes [{text, atWord?, boxes?}], source?, page? (light|dark). plan_edit adds imageSize and finds boxes on macOS; elsewhere pass boxes as 0–1 fractions of the screenshot.'`, `example` with a `/clips/article.png`, `imageSize {1290, 2796}`, one quote with two boxes, `source: 'example.com'`.

Camera over time (the "slow zoom/scroll"; no overshoot):

- Focus = union of the current quote's boxes; no boxes at all → focus `{0.5, 0}` region width 1 (top of the page).
- From entry to quote 0's sweep start: zoom eases from `0.85 × fit` (min 1) to `fit`, focus fixed (ease-in-out over the whole span, not `easedProgress`, so it reads as a slow push).
- At each later quote's start: focus and zoom move to that quote's over `PAN_MS = 500` with `easedProgress`.

Frame items, back to front: card `image` (ref `data.image`, the card box, `radius: bodyPx × 0.4`, `cover` from the camera); for each box of each started quote, a `rect` over the box's screen rect padded by 8 % of its height, width × `lineShown`, fill `MARKER` on a light page; on a dark page a solid `#facc15ff` bar under the line, 12 % of the line height, same width; `source` in a `neutral` pill below the card through `textBlock` at `ctx.bodyPx`. No item uses `accent` except the source pill's dot (one accent item).

`SOURCE_TEXT_SMALL` (warning, via `ctx.report`, once per frame call, path `data.quotes[k]`): a box's screen height at fit zoom `< 0.5 × ctx.minTextPx`. Message: `'the quoted text is too small to read even zoomed in'`; hint: `'take the screenshot closer (browser zoom 150 %, or a narrower window) or pick a shorter quote'`.

- [ ] **Step 1: Write the failing tests.**
  - `sweep.test.ts`: `atWord wins over matching`; `matches spoken words when no atWord`; `falls back to settle`; `second unmatched quote follows the first by 400 ms`; `lineShown fills line 1 before line 2`.
  - `source-card.test.ts` (helpers in `packages/viz/test/support/frames.ts`):
    - `marker lands on the box`: one box `{0.1, 0.5, 0.8, 0.02}`, at settle + 2000 ms the marker rect's centre equals `toScreen` of the box centre ±1 px and its width equals the box's screen width ±1.
    - `no marker before the sweep starts`.
    - `tall page opens on the quote`: image 1290×12000, box at y 0.8 → at localMs 0 the box's screen centre is inside the card.
    - `landscape page keeps its full width`: 9:16, image 1440×900 → image item width equals `ctx.box.width`.
    - `dark page uses an underline bar` (`#facc15ff`, height < box height).
    - `no boxes: no marker, no error`.
    - `reports SOURCE_TEXT_SMALL` for a box height 0.002 on a 1290×12000 image.
- [ ] **Step 2: Run** `pnpm vitest run --project unit packages/viz/src/templates/source-card` — FAIL.
- [ ] **Step 3: Implement** `sweep.ts`, `source-card.template.ts`, `index.ts`; add the catalog import, README row, two proof cases.
- [ ] **Step 4: Run** the step 2 command plus `pnpm vitest run --project unit packages/viz/src/templates/catalog.test.ts packages/viz/test/contract` — PASS. Then `VIZ_PROOF_DIR=packages/viz/test/proof/out pnpm vitest run --project unit packages/viz/test/proof` and look at the source-card SVGs at 9:16 and 16:9; put their paths in the task report.
- [ ] **Step 5: Commit** `feat(viz): source-card template` plus a changeset for `@reelsmith/viz` (minor).

---

### Task 3: Match quote text to Vision lines (mcp domain)

**Files:**

- Create: `packages/mcp/src/domain/source-text-match.ts`, `source-text-match.test.ts`

**Interfaces:**

- Consumes: `SeenTextLine` from `packages/mcp/src/ports/broll-library.port.ts` (0–1 units, top left); `wordKey` from `@reelsmith/viz` if exported (else a local lowercase, NFKC, strip-punctuation key; check `packages/viz/src/index.ts`).
- Produces: `quoteBoxes(quote: string, lines: readonly SeenTextLine[]): FractionBox[] | undefined`.

Algorithm (the part the signature does not decide): sort lines top to bottom (y, then x for lines whose y differs by < half a line height); flatten to words keeping each word's line index and character offset; join a word split by a line-end hyphen with the next line's first word; find the shortest window of consecutive lines whose words contain the quote's words in order with ≥ 80 % of them present (greedy in-order scan from each start line); return one box per line in the window, the first and last trimmed horizontally by the character fraction where the quote starts/ends. `undefined` when no window reaches 80 % or the quote has fewer than 3 words that key to non-empty.

- [ ] **Step 1: Failing tests:** `finds a one-line quote` (trimmed x within 0.01 of expected); `matches across a line break` (two boxes); `joins a hyphenated line end`; `tolerates one misread word` (1 of 8 words wrong → found); `curly and straight quotes match`; `undefined when under 80 %`; `picks the shortest window when the phrase repeats` (earliest shortest).
- [ ] **Step 2: Run** `pnpm vitest run --project unit packages/mcp/src/domain/source-text-match.test.ts` — FAIL.
- [ ] **Step 3: Implement** `quoteBoxes`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(mcp): match a quoted sentence to text seen in a screenshot`.

---

### Task 4: plan_edit fills imageSize and boxes

**Files:**

- Create: `packages/mcp/src/application/source-card-prep.ts`, `packages/mcp/test/application/source-card-prep.test.ts` (follow the folder the neighbouring plan-edit tests use)
- Modify: `packages/mcp/src/application/plan-edit.ts` (`PlanEditDeps` gains `readonly broll?: Pick<BrollLibrary, 'findText'>`; `services.broll` already satisfies it; call the prep after `withRealSourcePath`, merge its warnings into the returned `warnings`)

**Interfaces:**

- Consumes: `BrollProbe.probe` (gives `width`, `height`), `BrollLibrary.findText`, `FileInspector.inspect` (for `sizeBytes`/`mtimeMs` the probe needs), Task 3 `quoteBoxes`, `SourceCardSlots` from `@reelsmith/viz` (export it from the package index if it is not reachable).
- Produces: `prepareSourceCards(deps: { files: FileInspector; probe: BrollProbe; broll?: Pick<BrollLibrary, 'findText'> }, plan: EditPlan): Promise<{ plan: EditPlan; warnings: PlanIssue[] }>`.

Rules:

- Only visuals with `template === 'source-card'` whose `data` parses with `SourceCardSlots`; anything else is left for the validator to report.
- `imageSize` is always (re)written from the probe; probe failure leaves the visual unchanged (the missing-image error comes from `visualImageIssues`).
- A quote that already has `boxes` is never touched.
- Missing boxes: one `findText({ path, atMs: [0], size })` per image (not per quote), `size` scaled by `min(1, 4096 / width, 16384 / height)`, rounded to even numbers. Each quote without boxes gets `quoteBoxes(text, lines[0])`.
- Warning `SOURCE_TEXT_NOT_FOUND` (path `visuals[i].data.quotes[k]`) when a quote ends without boxes. Message: `'could not find this quote in the screenshot, so it will show without a highlight'`. Hint when `findText` is absent or returns `undefined`: `'on Windows and Linux, pass boxes: 0–1 fractions of the screenshot around each quoted line'`; otherwise `'copy the sentence exactly as the page shows it, or pass boxes'`.
- The returned plan is what gets hashed and saved, so the same input gives the same planId.

- [ ] **Step 1: Failing tests** with fakes for probe and finder: `writes imageSize from the probe`; `fills boxes from the finder`; `keeps boxes the agent wrote` (finder never called); `one finder call per image`; `decodes tall images at a capped size` (1290×40000 → size height 16384, width 528); `no finder warns and keeps the card` (warning with the Windows hint, plan still valid); `leaves other templates alone`; plus one `planEdit` test that the saved plan carries `imageSize` and `boxes`.
- [ ] **Step 2: Run** `pnpm vitest run --project unit <the new test file> packages/mcp/test/tools/plan-edit*.test.ts` — FAIL.
- [ ] **Step 3: Implement** the prep and the plan-edit call (keep plan-edit ≤ 300 lines).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(mcp): plan_edit sizes source-card screenshots and finds quoted lines` plus a changeset for `@reelsmith/mcp` (minor).

---

### Task 5: Agent guidance

**Files:**

- Modify: `skills/reelsmith-visuals/SKILL.md`, `styles/mural/GUIDE.md` (net bytes ≤ 0), `packages/viz/README.md` if Task 2 left notes

Content (short; the template summary already reaches `list_assets`):

- When: the speaker cites a real article, study or post and its exact wording matters → `source-card`; no screenshot or a social post → the existing `receipt-card`.
- How to capture: open the page in your own browser tool (Claude in Chrome: `computer` action `screenshot` with `save_to_disk: true` returns a file path) or ask the user to save one; pass that absolute path as `image`. Reelsmith never opens the page.
- Copy each quoted sentence exactly as on the page into `quotes[].text`; on Windows/Linux also pass `boxes`.
- Privacy: never capture chats, inboxes, logged-in dashboards, or other people's names and avatars; crop or blur first.
- `SOURCE_TEXT_SMALL` → re-take the screenshot at 150 % browser zoom.

- [ ] **Step 1:** Edit both files; `wc -c styles/mural/GUIDE.md` ≤ 33 500.
- [ ] **Step 2:** `pnpm vitest run --project unit packages/mcp/test` for any guide-size or skill-catalog test (grep `GUIDE.md` under `packages/*/test` to find them) — PASS.
- [ ] **Step 3: Commit** `docs(skills): when and how to use source-card`.

---

## Final whole-branch review

After Task 5: one reviewer reads `git diff main...feat/motion-p5` against this plan and the Global Constraints, then the master merges per the orchestration handoff (rebase on local `main`, fast-forward, update the B.11 table in `docs/research/stock-broll-retrieval.md`).
