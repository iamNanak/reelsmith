# Motion Phase 0: Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the engine the building blocks every later motion feature needs (item transforms, rounded images, gradient fills, named entrances, word-driven steps, a reel-wide motion family), without changing any frame a current plan renders.

**Architecture:** viz stays pure: templates return display items; new optional item fields (`transform`, image `radius`, rect `gradient`) are drawn by render's CanvasKit adapter. Entrances and steps are pure viz domain modules driven by `Motion` and the anchored words' output timing. The motion family is a style slot (`styles/mural/slots.schema.json`), read by render's visual setup and passed to viz on every frame request.

**Tech Stack:** TypeScript strict, zod, d3-ease, canvaskit-wasm, vitest, pnpm workspaces.

**Spec:** `/Users/nanak/.claude-work/plans/moonlit-percolating-pelican.md` (Phase 0 and "Safety rules").

## Global Constraints

- Absent = today: with none of the new fields/slots set, every display list and every rendered frame is byte-identical to `main` (golden smoke frame hashes match).
- No change to `packages/schema` in this phase. The motion family is a style slot, not an edit-plan field.
- Overshoot is allowed only in the named entrances `pop` (back-out, peak scale ≤ 1.12) and `bounce` (≤ 3 bounces, settled by 600 ms). Values (bar length, counter value, ring sweep) never overshoot.
- Entrances last 300–500 ms; an exit is never longer than its entrance.
- Code standards: functions ≤ 40 lines, files ≤ 300 lines, complexity ≤ 10, named exports only, domain never does I/O, packages import each other only by package name.
- Mac/Windows parity: nothing platform-specific in render.
- Never use the talking-head-01 test clip; test end-to-end only with `~/Movies/Reelsmith/test-media/jupitrr-person.mp4`; never commit test media.

## Review Focus

1. Safe-area and caption-overlap checks (`itemBox`, `reachesCaptions`, `OUTSIDE_SAFE_AREA`) must see an item where it is _drawn_, transform included. Otherwise a scaled pop could slip into the captions unnoticed. Task 1 pins it.
2. A step anchored to a word removed by a cut must still fire, at the next kept word, not vanish or fire at 0 ms. Task 4 pins it.
3. A visual shorter than its entrance must still end fully settled, not frozen mid-pop. Task 3 pins it.
4. The render cache key (`JSON.stringify(list.items)` in `visual-pass.ts`) must change when only a transform changes, or a pop would freeze. Task 2 pins it.
5. An unknown or misspelled `motion.family` in the style slots must be a clear plan error, not silently ignored. Task 6 pins it.

---

### Task 1: Display-list fields in viz (types, bounds)

**Files:**

- Modify: `packages/viz/src/domain/display-list.ts`
- Modify: `packages/viz/src/domain/item-box.ts`
- Modify: `packages/viz/src/index.ts` (export the new types)
- Test: `packages/viz/src/domain/display-list.test.ts`, `packages/viz/src/domain/item-box.test.ts` (create if missing)

**Interfaces:**

- Produces:
  - `interface ItemTransform { readonly scale: number; readonly originX: number; readonly originY: number; readonly dx?: number; readonly dy?: number }` — added to `ItemBase` as `transform?: ItemTransform`. Drawn as translate(dx,dy), then scale about (originX, originY).
  - `DisplayImage.radius?: number` (rounded clip, px).
  - `interface RectGradient { readonly from: DisplayColor; readonly to: DisplayColor; readonly angleDeg: number }` — `DisplayRect.gradient?: RectGradient` (when set, replaces `fill` for painting; `fill` stays required as the fallback).
  - `transformBox(box: Box, t: ItemTransform | undefined): Box` in `item-box.ts`.
  - `itemBox()` now returns the transformed box.

- [ ] **Step 1: Write failing tests**

```ts
// item-box.test.ts
it('scales a rect about its origin', () => {
  const rect = {
    kind: 'rect',
    x: 100,
    y: 100,
    width: 100,
    height: 50,
    fill: 'accent',
    transform: { scale: 2, originX: 150, originY: 125 },
  } as const;
  expect(itemBox(rect)).toEqual({ x: 50, y: 75, width: 200, height: 100 });
});
it('moves by dx/dy', () => {
  const rect = {
    kind: 'rect',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    fill: 'accent',
    transform: { scale: 1, originX: 0, originY: 0, dx: 5, dy: -3 },
  } as const;
  expect(itemBox(rect)).toEqual({ x: 5, y: -3, width: 10, height: 10 });
});
it('is unchanged without a transform', () => {
  /* existing rect → same box as before */
});
```

- [ ] **Step 2: Run** `pnpm --filter @reelsmith/viz exec vitest run src/domain/item-box.test.ts` — Expected: FAIL (types/behaviour missing).
- [ ] **Step 3: Implement** the types and `transformBox` (scale about origin, then add dx/dy). `fadeItem` keeps `transform`/`radius`/`gradient` untouched (spread already does). Scale ≤ 0 gives a zero-size box at the origin.
- [ ] **Step 4: Run** the viz unit tests and the contract test: `pnpm --filter @reelsmith/viz test` — Expected: PASS, no existing test changed.
- [ ] **Step 5: Commit** `feat(viz): optional item transform, image radius and rect gradient`

### Task 2: Render draws transform, radius and gradient

**Files:**

- Modify: `packages/render/src/ports/visual-frames.port.ts` (mirror the three fields exactly as Task 1)
- Modify: `packages/render/src/adapters/canvaskit-display-items.adapter.ts`
- Test: `packages/render/src/adapters/canvaskit-display-items.adapter.test.ts` (or the existing painter test file beside it)

**Interfaces:**

- Consumes: Task 1's `ItemTransform`, `DisplayImage.radius`, `RectGradient`.
- Produces: `buildDrawable` handles all three. `Drawable.bounds` is the transformed bounds (same maths as `transformBox`).

- [ ] **Step 1: Write failing tests** (real CanvasKit, as the existing adapter tests do):
  - a rect with `transform.scale 2` reports bounds twice the size around the origin, and its pixels land there;
  - an image with `radius: 20` leaves its corner pixel transparent and its centre pixel opaque;
  - a rect with `gradient {from:'#ff0000ff', to:'#0000ffff', angleDeg: 0}` has a reddish left pixel and a bluish right pixel;
  - `transform.scale 0` draws nothing and does not throw;
  - `radius` larger than half the short side is clamped (no throw, circle-like result);
  - an item without the new fields produces identical pixels to `main` (compare with a stored checksum taken from the current adapter in the same test).
- [ ] **Step 2: Run** `pnpm --filter @reelsmith/render exec vitest run src/adapters/canvaskit-display-items` — Expected: FAIL.
- [ ] **Step 3: Implement** a `withTransform(canvas, t, draw)` helper (save → translate(dx,dy) → translate(origin) → scale → translate(−origin) → draw → restore) used by every drawable. Image radius: `clipRRect` inside save/restore. Gradient: `ck.Shader.MakeLinearGradient` across the rect at `angleDeg`, colours from `resolveColor`, shader deleted in `dispose`.
- [ ] **Step 4: Run** the render unit tests — Expected: PASS. Also confirm the visual-pass cache key changes with a transform: add a test in `packages/render/src/application/passes/visual-pass.test.ts` where two frames differ only in `transform.scale` and both are painted (painter called twice).
- [ ] **Step 5: Commit** `feat(render): draw item transforms, rounded images and gradient rects`

### Task 3: Named entrances (viz domain)

**Files:**

- Create: `packages/viz/src/domain/entrances.ts`
- Test: `packages/viz/src/domain/entrances.test.ts`

**Interfaces:**

- Consumes: Task 1 `ItemTransform`; `Box` from `safe-area.ts`; `ease`/`Easing` from `easing.ts`.
- Produces:
  - `type EntranceName = 'fade' | 'rise' | 'pop' | 'bounce' | 'slide-up' | 'slide-left' | 'draw-on' | 'count-up' | 'type'`
  - `const ENTRANCE_NAMES: readonly EntranceName[]`
  - `interface EntranceInput { readonly items: readonly DisplayItem[]; readonly name: EntranceName; readonly localMs: number; readonly durationMs: number; readonly box: Box }`
  - `applyEntrance(input: EntranceInput): DisplayItem[]`
  - `entranceMs(name: EntranceName, durationMs: number): number` — 400 ms by default, 500 for `bounce`/`type`, 300 for `fade`; never more than 40% of `durationMs`; never below 120 ms.

Behaviour per name (progress p = localMs / entranceMs, clamped; after p = 1 items are returned unchanged):

- `fade`: opacity × cubic-out(p). `rise`: dy = (1 − cubic-out(p)) × 6% of box height, plus fade.
- `pop`: scale = back-out(overshoot 1.7)(p) mapped so the peak is ≤ 1.12; origin = box centre.
- `bounce`: dy from −30% of box height, `easeBounceOut` (d3-ease), ≤ 3 bounces, settled at p = 1.
- `slide-up` / `slide-left`: dy / dx from 25% of the box, cubic-out, plus fade.
- `draw-on`: `path` items get `trim.end = p` (keeping any existing trim start); other items fade.
- `count-up`: no geometry change (templates already drive numbers through `motion.value`); fade only.
- `type`: `text` items show `ceil(p × length)` characters (UTF-16 safe: never split a surrogate pair); others fade.

- [ ] **Step 1: Write failing tests:**
  - every name at `localMs = entranceMs` returns the input items unchanged (deep equal);
  - `pop` peak scale over p∈[0,1] sampled at 50 points is ≤ 1.12 and > 1.0; `fade`/`rise`/`slide-*` never exceed scale 1;
  - `bounce` is settled (dy = 0, opacity 1) at p = 1 and its dy never goes above the box (no overshoot upward past 0 after first landing by more than 0.5 px);
  - `type` on `'₹72,71,947 🍕'` never yields a lone surrogate at any p;
  - `entranceMs('pop', 600)` = 240; `entranceMs('bounce', 10_000)` = 500; `entranceMs('fade', 200)` = 120;
  - **Review Focus 3:** a 300 ms visual with `pop`: at `localMs = 299` the items are within 1% of settled.
- [ ] **Step 2: Run** `pnpm --filter @reelsmith/viz exec vitest run src/domain/entrances.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with one small function per entrance (≤ 40 lines each) and a lookup table.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(viz): named entrances (fade, rise, pop, bounce, slide, draw-on, count-up, type)`

### Task 4: Word-driven steps (viz domain)

**Files:**

- Modify: `packages/viz/src/domain/motion.ts` (add `i` to `SpokenWord`)
- Create: `packages/viz/src/domain/steps.ts`, `packages/viz/src/domain/steps-slot.ts`
- Test: `packages/viz/src/domain/steps.test.ts`

**Interfaces:**

- Produces:
  - `SpokenWord.i: number` (the transcript word index, from `TimelineWord.i`).
  - `stepsSlot`: zod `z.array(StepSchema).max(12).optional()`, where `StepSchema = z.strictObject({ atWord: z.number().int().nonnegative(), do: z.enum(['reveal','focus','win','lose','pill','title']), target: z.string().max(24).optional(), text: z.string().max(40).optional() })`. Export `type Step`.
  - `stepStartMs(step: Step, spoken: readonly SpokenWord[] | undefined): number | undefined` — the local ms of the first spoken word with `i >= step.atWord`; undefined when none (step never fires) or when `spoken` is missing.
  - `activeSteps(steps: readonly Step[], motion: Motion): readonly { step: Step; progress: number }[]` — steps whose start has passed, in listed order, each with eased progress over `motion.timing.itemInMs`.
- Existing behaviour unchanged: `spokenWords()` only adds the `i` field.

- [ ] **Step 1: Write failing tests:**
  - `stepStartMs({atWord: 3}, words 0..5 at 300 ms apart)` = start of word 3;
  - **Review Focus 2:** word 3 cut (absent from `spoken`) → start of word 4; atWord past the last kept word → undefined;
  - a word joined by `captions.replace` (`joinedTo` set, filtered out of `spoken`) → the next shown word;
  - two steps with the same `atWord` keep listed order in `activeSteps`;
  - `activeSteps` progress is 0 at the step start, 1 after `itemInMs`;
  - `motionAt()` output for an existing fixture is unchanged except for the added `i` fields.
- [ ] **Step 2: Run** `pnpm --filter @reelsmith/viz exec vitest run src/domain/steps.test.ts src/domain/motion` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the whole viz suite — Expected: PASS.
- [ ] **Step 5: Commit** `feat(viz): word-driven steps for visuals`

### Task 5: Step validation (viz + mcp)

**Files:**

- Create: `packages/viz/src/domain/step-issues.ts` (pure: `stepIssues(steps, anchor, targets): VizIssue[]`)
- Modify: `packages/viz/src/application/validate-visual.ts` (call it when `data.steps` is present; templates pass their valid targets in Phase 2, so in this phase `targets` is `undefined` = skip target check)
- Modify: `packages/mcp/src/domain/visual-issues.ts` (`STEP_WORD_CUT`, needs the timeline)
- Test: `packages/viz/src/domain/step-issues.test.ts`, `packages/mcp/src/domain/visual-issues.test.ts`

**Interfaces:**

- Consumes: Task 4 `Step`, `stepsSlot`; `VizSpec.anchor` (`startWord`, `endWord`).
- Produces issue codes (path `data.steps.<n>`):
  - `STEP_OUTSIDE_ANCHOR` error — `atWord` < `anchor.startWord` or > `anchor.endWord`.
  - `STEPS_OUT_OF_ORDER` error — an `atWord` lower than the one before it.
  - `STEP_TARGET_UNKNOWN` error — `target` not in `targets` (only when `targets` is given).
  - `STEPS_TOO_CLOSE` warning (mcp, needs times) — two steps < 250 ms apart in output time.
  - `STEP_WORD_CUT` warning (mcp) — `atWord` is cut; message names the word it will fire on instead.

- [ ] **Step 1: Write failing tests** for each code, plus: no `steps` → no issues; equal `atWord` values are not "out of order".
- [ ] **Step 2: Run** the two test files — Expected: FAIL.
- [ ] **Step 3: Implement**; wire `STEP_WORD_CUT`/`STEPS_TOO_CLOSE` into the existing `visualIssues` call path in `packages/mcp/src/application/plan-edit.ts` (no new stage).
- [ ] **Step 4: Run** `pnpm --filter @reelsmith/viz test && pnpm --filter @reelsmith/mcp test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(viz,mcp): validate visual steps against the anchor and the cuts`

### Task 6: Reel motion family (style slot → render → viz)

**Files:**

- Modify: `styles/mural/slots.schema.json` (add optional `motion: { family: enum ['pop','slide','type'] }`, `additionalProperties: false`)
- Modify: `packages/render/src/application/visual-setup.ts` (`ScheduledVisual.family?: MotionFamily`, read from `plan.style.slots.motion.family`)
- Modify: `packages/render/src/application/passes/visual-pass.ts` (`visualRequest` passes `family`)
- Modify: `packages/viz/src/application/frame-context.ts` (`VisualFrameRequest.family?: MotionFamily`; no rise when an entrance applies)
- Modify: `packages/viz/src/application/visual-frame.ts` (`placed()` applies `applyEntrance` to the content when an entrance applies)
- Create: `packages/viz/src/domain/motion-family.ts`
- Modify: `styles/mural/GUIDE.md` (one short paragraph: what `motion.family` does; default when absent)
- Test: `packages/viz/src/domain/motion-family.test.ts`, `packages/viz/src/application/visual-frame.test.ts`, `packages/render/src/application/visual-setup.test.ts`, `packages/mcp/test/tools/plan-edit.test.ts`

**Interfaces:**

- Consumes: Task 3 `applyEntrance`, `EntranceName`.
- Produces:
  - `type MotionFamily = 'pop' | 'slide' | 'type'`
  - `familyEntrance(family: MotionFamily): EntranceName` — pop→`pop`, slide→`slide-up`, type→`type`.
  - `entranceFor(request: { family?: MotionFamily; data: Record<string, unknown> }): EntranceName | undefined` — `data.entrance` when it is a known `EntranceName`, else the family's, else undefined (= today's rise + fade, untouched path).

- [ ] **Step 1: Write failing tests:**
  - `visualFrame` with no family and no `data.entrance` returns exactly what `main` returns for every proof case (snapshot taken from current code before the change);
  - with `family: 'pop'`, items at `localMs` 100 carry a `transform` with scale < 1.12 and the content box has no rise;
  - render `visual-setup` reads `{ motion: { family: 'slide' } }` from the style slots into `ScheduledVisual.family`;
  - **Review Focus 5:** `plan_edit` with `style.slots.motion = { family: 'bouncy' }` returns the slot-validator error (existing ajv path), naming `style.slots.motion.family`.
- [ ] **Step 2: Run** the four test files — Expected: FAIL.
- [ ] **Step 3: Implement.** Hard-cut splits never get an entrance (keep `hardCutMotion`). The whole-visual fade-out on exit stays as today.
- [ ] **Step 4: Run** `pnpm check` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: reel-wide motion family style slot`

### Task 7: Rules, docs and proof

**Files:**

- Modify: `.claude/skills/add-visual-template/SKILL.md` (overshoot rule: only the named `pop`/`bounce` entrances; values never overshoot; layout list adds `split`)
- Modify: `packages/viz/README.md` (display-list fields; entrances and steps sections)
- Modify: `packages/viz/test/proof/proof-visuals.ts` (one proof case per family on `stat-counter`)
- Create: changesets for `@reelsmith/viz`, `@reelsmith/render`, `@reelsmith/mcp` (minor)
- Modify: `docs/progress.md` (on merge only)

- [ ] **Step 1:** Update the docs and proof cases.
- [ ] **Step 2: Run** `VIZ_PROOF_DIR=<scratchpad>/proof pnpm --filter @reelsmith/viz exec vitest run test/proof` and view the SVGs for the three families.
- [ ] **Step 3: Run** the full gate: `pnpm check`, then `pnpm golden:run --set smoke`. Expected: every case keeps identical frame hashes (nothing in Phase 0 is used by existing plans).
- [ ] **Step 4:** End-to-end on the Jupitrr clip through the MCP: a plan with `style.slots.motion = { family: 'pop' }` and one `stat-counter` visual → `plan_edit` → `render` → `look` at the visual's first 400 ms. Expected: the counter card pops in.
- [ ] **Step 5: Commit** `docs: motion foundations (entrances, steps, families)`
