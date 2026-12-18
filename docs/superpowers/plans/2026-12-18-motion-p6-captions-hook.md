# Motion Phase 6: captions and hook — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship motion items #14 (`small-plain` caption preset), #15 (highlighter / tape / brush shapes behind key words), #29 (emoji beside the caption word) and #13 (hook card with an image and a count-up number), plus the Phase 1 follow-up where the hook-position advice contradicts itself.

**Architecture:** Everything stays "agent writes data, engine draws". Caption shapes are a new optional `shape` on the existing `keyword` pill highlight in `captions.json`; render turns them into polygon plates. Emoji placement is a render option (no plan field). The hook image and count are new optional fields of the Mural `hook` style slot, drawn by a new render pass from a pure display list, placed together with the hook text by `placeHook`. All new fields are optional; absent means byte-identical output — except the hook-position fix, which deliberately moves some `auto` hooks (see Task 1).

**Tech Stack:** TypeScript strict, Vitest, CanvasKit (render adapters), zod (MCP tool input), JSON style data.

**Spec:** `~/reelsmith-paused/plans/motion-master-plan.md` → "Phase 6" and "Safety rules"; mockup cards 13, 14, 15, 29 in `~/Desktop/Reelsmith-Motion-Concepts.html`; handoff `~/reelsmith-paused/MOTION-HANDOFF.md` → "Next round" (follow-up: HOOK_COVERS_FACE "auto" advice vs COVER_OUTSIDE_CROP "middle").

## Global Constraints

- No change to `packages/schema`. New fields live in `styles/mural/*.json` and render options only.
- Absent = today: with no new field set, frames are byte-identical (Task 1 is the one intended exception).
- Overshoot only in named `pop` (≤ 1.12) and `bounce`. Numbers and shapes never overshoot.
- No random motion: shape edges (brush, tape) come from a fixed formula, same on Mac/Windows/Linux.
- Warnings never block a render; only an unrenderable plan is an error.
- Text ≥ 4 % of frame height (77 px on the 1920 design canvas); everything inside the safe box.
- Code standards: functions ≤ 40 lines, files ≤ 300 lines, named exports, domain pure (no I/O).
- Do not edit `packages/viz` (Phase 2 works there in parallel) except the one emoji-spot change in Task 6. Keep edits to shared files (`styles/mural/GUIDE.md`, `skills/`) small, in Task 11 only.
- No golden run in this phase (one golden smoke run after all motion phases). `pnpm check` once at the end, plus a Jupitrr end-to-end render.
- Test clip: `~/Movies/Reelsmith/test-media/jupitrr-person.mp4` only. Never commit it.

## Review Focus

1. **A two-line hook on a face that sits mid-frame** — expected: `auto` keeps the card off the face and inside the cover crop if any place allows it; if none does, one clear warning that says to shorten the hook, never two warnings that point at each other. (Task 1 test `auto: no in-crop place clear of the face → one warning, shorten hint`.)
2. **A key word on the last line end, near the right edge, with a `tape` shape** — expected: the tilted tape stays inside the safe box and the caption paint box. (Task 4 test `tape on a full-width word stays inside the safe box`.)
3. **`emojiPlacement: "caption"` when the word's page ends before the pop does** — expected: the emoji leaves with its caption line, never floats alone. (Task 6 test `caption emoji exits when its page ends`.)
4. **Hook count `to` = 7271947 with Indian grouping and `₹`** — expected `₹72,71,947`, never `₹7.3M`, and the width is fixed at the final value so the line does not jitter while counting. (Task 7 tests.)
5. **A three-line hook plus image plus count** — expected: header shrinks, then drops the image with a warning; never pushes text out of the safe box. (Task 9 test `three lines + image + count: image dropped, HOOK_HEADER_DROPPED`.)

---

## File map

| File                                                                                                                                  | Change                                                  | Task |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---- |
| `packages/render/src/domain/hook-position.ts`                                                                                         | cover-band preference and nudge in `auto`; `extraTopPx` | 1, 9 |
| `packages/render/src/domain/cover-band.ts`                                                                                            | **new**: the 1:1 cover band constants (one source)      | 1    |
| `packages/render/src/application/hook-scene.ts`                                                                                       | passes the cover band and the header height             | 1, 9 |
| `packages/mcp/src/domain/cover-issues.ts`                                                                                             | uses the shared band; new hint text                     | 1    |
| `styles/mural/captions.json`                                                                                                          | presets `small-plain`, `highlighter`, `tape`, `brush`   | 2, 5 |
| `packages/render/src/domain/caption-axes.ts`, `caption-axes-parse.ts`                                                                 | `keyword` pill gets optional `shape`, `ms`              | 3    |
| `packages/render/src/domain/caption-shapes.ts`                                                                                        | **new**: pure shape geometry                            | 3    |
| `packages/render/src/domain/caption-plates.ts`, `caption-highlight.ts`, `caption-paint.ts`, `caption-paint-box.ts`                    | shaped pills, their timing and bounds                   | 4    |
| `packages/render/src/adapters/canvaskit-caption-draw.ts`                                                                              | draws polygon plates                                    | 4    |
| `packages/viz/src/application/emoji-pop.ts`                                                                                           | optional `beside` box in `EmojiFrameRequest`            | 6    |
| `packages/render/src/ports/emoji-frames.port.ts`, `application/frame-passes-emoji.ts`                                                 | caption placement                                       | 6    |
| `packages/mcp/src/domain/render-look.ts`, `adapters/tools/render-look-input.ts`, `render.tool.ts`, `adapters/real/real-reel-parts.ts` | `emojiPlacement` input                                  | 6    |
| `packages/render/src/domain/hook-count.ts`                                                                                            | **new**: count-up formatting                            | 7    |
| `styles/mural/slots.schema.json`, `render/src/domain/hook-slot.ts`, `hook-cue.ts`, `hook-binder.ts`                                   | `hook.image`, `hook.count`                              | 8    |
| `packages/render/src/domain/hook-header.ts`                                                                                           | **new**: header layout, shrink, display list            | 9    |
| `packages/render/src/application/passes/hook-header-pass.ts`                                                                          | **new**: draws the header                               | 10   |
| `packages/render/src/application/frame-passes.ts`, `render-scene.ts`                                                                  | wire the pass and image loading                         | 10   |
| `packages/mcp/src/domain/hook-image-issues.ts`, `application/craft-checks.ts`                                                         | `HOOK_IMAGE_MISSING` in plan_edit                       | 10   |
| `styles/mural/GUIDE.md`, `skills/reelsmith-captions/SKILL.md`, `docs/progress.md`                                                     | docs                                                    | 11   |

---

### Task 1: Hook position follow-up — `auto` respects the cover crop

**Problem today (verified in code):** `COVER_OUTSIDE_CROP` (plan_edit, `mcp/src/domain/cover-issues.ts`) says "use middle". `middle` (y 860) often covers the face, so render's `HOOK_COVERS_FACE` (`render/src/domain/hook-position.ts`) says "use auto". `auto` tries `upper` first (y 520), and a 2-line `upper` block spans 388–652, above the crop top (420). plan_edit doesn't check `auto` at all, so the agent loops or gives up.

**Fix:** `auto` prefers places inside the cover band, and may nudge a designer position just enough to fit the band. Both hints then point to `auto`.

**Files:**

- Create: `packages/render/src/domain/cover-band.ts`
- Modify: `packages/render/src/domain/hook-position.ts`, `packages/render/src/application/hook-scene.ts`, `packages/render/src/index.ts` (export), `packages/mcp/src/domain/cover-issues.ts`
- Test: `packages/render/src/domain/hook-position.test.ts`, `packages/mcp/src/domain/cover-issues.test.ts`

**Interfaces:**

- Produces: `COVER_BAND_SHARE = { top: 420 / 1920, bottom: 1500 / 1920 }` and `coverBand(designHeight: number): { top: number; bottom: number }` (rounded px) in `cover-band.ts`, exported from `@reelsmith/render`.
- Produces: `HookPlaceInput.coverBand?: { top: number; bottom: number }`. Absent → today's behaviour exactly.

**Auto order (with `coverBand`):** for each tier, positions in designer order:

1. designer y, clears face and captions, inside the band;
2. the same position nudged (centre clamped so the block sits inside the band), clears face and captions;
3. a designer position outside the band that clears face and captions → one warning `COVER_OUTSIDE_CROP` (render-side, hint: shorten the hook);
4. otherwise today's fallback run on the **nudged** candidates (clear captions → `HOOK_COVERS_FACE`; else highest → `HOOK_CAPTION_COLLISION`), so the card at least stays in the crop and only one warning is raised.

Named positions are never nudged (the agent asked for them). Hints differ by request: a named position's `HOOK_COVERS_FACE` says "use auto"; an `auto` one says "shorten the hook to fewer lines" (auto already tried everything).

- [ ] **Step 1: Write failing tests in `hook-position.test.ts`**
  - `auto: 2-line upper outside the band is nudged down into it` — positions upper 520 / middle 860 / top 330, `lines: 2`, step 132, band 420–1500, face box y 700–1100 → `position: 'upper'`, `centreY: 552` (block 420–684), no issues.
  - `auto: in-band designer position beats a nudge` — face y 300–600 → `middle` at 860, no issues.
  - `auto: no in-crop place clear of the face → one warning, shorten hint` — face y 380–1300, no captions → exactly one issue, `HOOK_COVERS_FACE`, hint contains `"Shorten the hook"`, and the block (centre ± 132) lies inside 420–1500.
  - `auto: out-of-band place clear of the face → COVER_OUTSIDE_CROP only` — positions upper 520 / top 330 only, face y 500–1400, 1 line → `top`, one issue `COVER_OUTSIDE_CROP`.
  - `named position is never nudged` — `requested: 'upper'`, 2 lines → `centreY: 520`.
  - `no coverBand → unchanged` — the existing tests stay green untouched.
- [ ] **Step 2: Run** `pnpm --filter @reelsmith/render exec vitest run src/domain/hook-position.test.ts` → new tests FAIL.
- [ ] **Step 3: Implement** `cover-band.ts`, add `coverBand` to `HookPlaceInput`, tiers 1–4 in `autoChoice` (keep each function ≤ 40 lines; split tiers into helpers). `HOOK_COVERS_FACE` hint for a named position: `'Use position "auto": it keeps the card off the face and inside the cover crop when it can.'`; for `auto`: `'Shorten the hook to fewer lines; there is no place clear of the face for this many.'` In `hook-scene.ts` `placeInput`, pass `coverBand: coverBand(input.designSize.height)`.
- [ ] **Step 4: mcp** — `cover-issues.ts` imports `coverBand` from `@reelsmith/render` (drop its own 420/1500 constants, keep exported names as aliases if tests use them). New hint for `COVER_OUTSIDE_CROP`: `'Use position "auto" (it keeps the card inside the crop and off the face), or one of: <in-crop names>.'` Test `cover-issues.test.ts`: `hint suggests auto first`.
- [ ] **Step 5: Run** both test files → PASS.
- [ ] **Step 6: Commit** `fix(render,mcp): hook "auto" keeps the card inside the cover crop`.

---

### Task 2: #14 `small-plain` caption preset (data only)

**Files:**

- Modify: `styles/mural/captions.json`
- Test: `packages/render/src/domain/caption-presets-packs.test.ts` (or the test that loads the Mural presets — add one case)

Preset (exact values):

```json
"small-plain": {
  "label": "Small plain",
  "description": "Two or three words at a time, small, on a dark pill, the spoken word in yellow; visuals lead",
  "font": "fonts/Poppins-Bold.ttf",
  "sizePx": 78,
  "lineHeight": 1.3,
  "uppercase": false,
  "lines": { "max": 1, "chars": 16 },
  "color": "#FFFFFF",
  "highlightColor": "#FFE14D",
  "stroke": { "color": "#111111", "widthPx": 0 },
  "treatment": { "kind": "box", "shape": "line", "color": "#111111", "radiusPx": 18, "padX": 22, "padY": 10 },
  "translation": { "sizePx": 62, "lineHeight": 1.2, "gapPx": 16, "maxLines": 2, "color": "#FFFFFF", "uppercase": false }
}
```

`sizePx` 78 is the smallest allowed (77 floor). `bottomY` stays the style default: lower would collide with the app UI zone (Phase 1 `PLATFORM_ZONES`).

- [ ] **Step 1: Failing test** `mural presets include small-plain and it parses` — load Mural captions, resolve `small-plain`, expect `lineRule` `{ kind: 'lines', max: 1, chars: 16 }`, `treatment.kind === 'box'`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** add the JSON. **Step 4:** run → PASS; also run the whole `caption-presets*` tests.
- [ ] **Step 5: Commit** `feat(styles): Mural small-plain caption preset`.

---

### Task 3: #15 shape geometry (pure) and parsing

**Design decision:** a shape is an option of the existing `keyword` pill highlight (key words = `captions.emphasis`), not a new highlight kind: `{ "kind": "keyword", "style": "pill", "color": "#FFE14D", "shape": "tape", "ms": 320 }`. `shape` absent = today's rounded pill. Shapes grow in when their word is first said (`ms`, default 300, range 120–600) and stay for the rest of the page. Before that, the key word shows in its rest colour with its stroke (like other emphasis words); once its shape starts, it switches to `highlightColor` without stroke (on the shape).

**Files:**

- Create: `packages/render/src/domain/caption-shapes.ts`, `caption-shapes.test.ts`
- Modify: `caption-axes.ts` (type + `CAPTION_LIMITS.shapeMs: [120, 600]`), `caption-axes-parse.ts` (`parseKeyword`)
- Test: `caption-presets.test.ts` (parse cases)

**Interfaces:**

- Produces: `type PillShape = 'highlighter' | 'tape' | 'brush'`; `Highlight` keyword pill variant gains `shape?: PillShape; ms?: number`.
- Produces: `interface Point { x: number; y: number }` and
  `shapeOutline(kind: PillShape, rect: Rect, progress: number, seed: number): readonly Point[]` — the polygon in frame px for a pill `rect` at grow `progress` 0–1 (eased by the caller).
  - `highlighter`: skewed bar, skewX −8°, top inset 15 % / bottom inset 5 % of the rect height, grows left→right (width × progress). 4 points.
  - `tape`: rect widened by 0.2 em each side (caller passes the grown rect), corners torn by the fixed offsets of the mockup (`2%,8% / 98%,0 / 100%,92% / 0,100%`), rotated about its centre by `tapeTilt(rect, slackPx)` degrees; grows by uniform scale 0.85→1 with opacity (no overshoot). 4 points.
  - `brush`: closed outline of 24 points; top and bottom edges offset by `0.08 × height × sin(k·i + seed)` (k fixed), ends rounded; grows left→right like highlighter. `seed` = the unit's first word index (stable per word, not random).
- Produces: `tapeTilt(width: number, slackPx: number): number` = `−min(3, asin(slackPx / (width / 2)) in degrees)` so a tilted corner rises at most `slackPx`.
- Produces: `outlineBounds(points): Rect`.

- [ ] **Step 1: Failing tests (`caption-shapes.test.ts`)**
  - `highlighter at progress 0.5 is half the width, left-anchored` — rect `{x:100,y:50,width:200,height:60}` → `outlineBounds` x ≈ 100 (minus skew offset ≤ 9 px), right edge ≤ 200 + skew.
  - `tape tilt keeps corners within slack` — width 600, slack 9 → bounds height ≤ 60 + 2×9.
  - `brush is deterministic` — same input twice → deep-equal; seed 3 vs 4 → differ.
  - `progress 0 → empty outline` for highlighter and brush; tape at 0 → empty.
- [ ] **Step 2: Failing parse tests** — `keyword pill with shape tape parses`; `unknown shape → error with "Did you mean"` (`'tap'` → `tape`); `shape on keyword colour → error`; `ms 50 → range error`.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat(render): caption shape geometry — highlighter, tape, brush`.

---

### Task 4: #15 drawing shaped pills

**Files:**

- Modify: `caption-plates.ts` (`Plate.outline?: readonly Point[]`; `markPad` adds slack for shapes), `caption-highlight.ts` (`pillsFor` builds shaped plates with timing; `unitColor`/`onFullPill` rule from Task 3), `caption-paint.ts` (pass the clock), `caption-paint-box.ts` (box covers `outlineBounds`), `adapters/canvaskit-caption-draw.ts` (`drawPlates` fills a path when `outline` is set; plate `opacity` for tape)
- Test: `caption-highlight.test.ts`, `caption-paint.test.ts`, `adapters/canvaskit-caption-layout.adapter.test.ts` (one pixel smoke)

**Interfaces:**

- Consumes: `shapeOutline`, `tapeTilt`, `outlineBounds` (Task 3).
- Produces: `Plate` gains `outline?: readonly Point[]` and `opacity?: number`; a plate without them draws exactly as today.
- Timing: `shapeProgress(unit, atMs, ms)` = eased (`ease-out`, no overshoot) `(atMs − unit.startMs) / ms`, clamped 0–1; without `atMs` (still frames from `captionPaintFor`) = 1.
- Slack: for a shaped keyword, `markPad` padY += `round(fontPx × 0.1)`; the same pad feeds `markedRows`, so plan checks reserve the room too.

- [ ] **Step 1: Failing tests**
  - `shaped key word before it is said has no plate and keeps its stroke`.
  - `shaped key word mid-grow has a plate with an outline and no stroke`.
  - `tape on a full-width word stays inside the safe box` — a one-word page whose word fills `captionTextArea` width → every outline point inside `look.safeBox`, and inside `paint.box`.
  - `two-line page: each piece of a split key word gets its own shape`.
  - `translation line never gets a shape`.
  - `no shape → plates deep-equal to main's output` (use an existing pill fixture).
  - Adapter: `drawPlates with outline fills the polygon` — 40×20 canvas, triangle outline → centre pixel coloured, corner pixel transparent.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS, plus all `caption-*` tests in render.
- [ ] **Step 5: Commit** `feat(render): key-word shapes drawn behind captions`.

---

### Task 5: #15 presets

**Files:** Modify `styles/mural/captions.json`; test in the presets test file.

Three presets, all `lines {max:2, chars:20}`, `treatment {kind:"strong"}`, `highlightColor` = text colour on the shape:

| id            | label       | highlight                                                                      | highlightColor |
| ------------- | ----------- | ------------------------------------------------------------------------------ | -------------- |
| `highlighter` | Highlighter | `{kind:"keyword", style:"pill", color:"#FFE14D", shape:"highlighter", ms:300}` | `#111111`      |
| `tape`        | Tape        | `{… color:"#F0E4C8", shape:"tape", ms:260}`                                    | `#222222`      |
| `brush`       | Brush       | `{… color:"#E5322D", shape:"brush", ms:320}`                                   | `#FFFFFF`      |

Descriptions must say "Needs captions.emphasis" like `bold-stack` and `gradient` do.

- [ ] **Step 1: Failing test** `mural has highlighter, tape and brush presets; each parses with its shape`. **Step 2:** FAIL. **Step 3:** JSON. **Step 4:** PASS.
- [ ] **Step 5: Edge test** `Devanagari key word with brush: rows come from font metrics` — a Hindi emphasis unit gets an outline whose bounds sit within `markedRows` + slack.
- [ ] **Step 6: Commit** `feat(styles): Mural highlighter, tape and brush caption presets`.

---

### Task 6: #29 emoji beside the caption word (`emojiPlacement: "caption"`)

**Design decision:** the emoji goes at the **end of the line that holds the word** (right of the line, or left of it when the right side has no room), not right after the word: placing it after a mid-line word would cover the next word. For the usual case — the key word ends its line, as in the mockup — that is right beside the word. Its size is the caption line height. It exits when its caption page ends (or the next pop starts). No room on either side → the usual spot above the captions.

**Files:**

- Modify: `packages/viz/src/application/emoji-pop.ts` (`EmojiFrameRequest.beside?: Box`; `emojiSpot` tries `beside` first), `packages/render/src/ports/emoji-frames.port.ts` (mirror field), `render/src/application/frame-passes-emoji.ts` (`besidePages` computes `beside` and `exitByMs`), `render/src/application/render-scene.ts` (`SceneRequest.emojiPlacement?: 'caption'`), `mcp/src/domain/render-look.ts`, `mcp/src/adapters/tools/render-look-input.ts`, `mcp/src/adapters/tools/render.tool.ts` (one sentence), `mcp/src/adapters/real/real-reel-parts.ts` (`lookOptions` passes it)
- Test: `viz/src/application/emoji-pop.test.ts`, `render/src/application/emoji-passes.test.ts`, `mcp/src/domain/render-look.test.ts`

**Interfaces:**

- `EmojiFrameRequest.beside?: Box` — the word's caption line box (frame px, incl. pill/plate pad). `emojiSpot`: square of side `beside.height`, gap `round(0.25 × side)`, right of the line if it fits in `safeBox`, else left; must not overlap `faceCore`; else today's spots.
- `RenderLook.emojiPlacement?: 'auto' | 'caption'`; `activeLook` keeps it only when emojis are on and it is `'caption'` (so plain render keys never change).
- zod: `emojiPlacement: z.enum(['auto','caption']).optional().describe('Where emoji pops sit: "auto" above the captions (default), "caption" beside the caption line of the word')`.

- [ ] **Step 1: Failing tests**
  - viz `beside: right of the line when room` / `left when the line touches the right edge` / `neither → above-captions spot` / `no beside → unchanged spots` (existing tests untouched).
  - render `caption emoji exits when its page ends` — pop at 1000 ms, page ends 1500 ms, next pop 3000 ms → scheduled `exitByMs: 1500`.
  - render `captions off → no beside, auto spot used` (no pages).
  - render `keyword pill page: beside box includes the pill pad`.
  - mcp `renderKey unchanged when emojiPlacement is auto or emojis off`; `caption placement changes the key`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(viz,render,mcp): emoji beside the caption word`.

Note: `real-project-exporter.adapter.ts` (desktop project export) keeps today's placement; noted in progress, not built here.

---

### Task 7: #13 count-up formatting (pure)

**Files:** Create `packages/render/src/domain/hook-count.ts`, `hook-count.test.ts`. (In render, not viz, to stay clear of Phase 2's viz work; viz's `formatLike` rounds to "7.3M", which is the wrong look for a hook.)

**Interfaces:**

- `interface HookCount { from: number; to: number; prefix?: string; suffix?: string; grouping: 'western' | 'indian' | 'none' }`
- `formatCount(value: number, count: HookCount): string` — rounds to the decimals of `to` (0–2), groups digits, adds prefix/suffix.
- `countAt(count: HookCount, progress: number): number` — eased `ease-out` from `from` to `to`, progress clamped 0–1, never beyond `to` (no overshoot), exactly `to` at 1.

- [ ] **Step 1: Failing tests**
  - `formatCount(7271947, {…, prefix:'₹', grouping:'indian'})` → `'₹72,71,947'`
  - `formatCount(1234567, {…, prefix:'$', grouping:'western'})` → `'$1,234,567'`
  - `formatCount(999, {…grouping:'indian'})` → `'999'`; `100000` → `'1,00,000'`
  - `formatCount(-4200, {…prefix:'₹', grouping:'indian'})` → `'-₹4,200'`
  - `to: 12.5` → `formatCount(3.14159, …)` → `'3.1'`
  - `suffix '%'` → `'68%'`; `grouping 'none'` → `'7271947'`
  - `countAt never passes to`: 100 samples in 0..1 for from 0 to 100 → all ≤ 100, last = 100; reversed (from 100 to 0) → all ≥ 0.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(render): hook count formatting with Indian grouping`.

---

### Task 8: #13 hook slot fields

**Files:** Modify `styles/mural/slots.schema.json` (hook properties), `render/src/domain/hook-slot.ts` (`readHookSlot`), `render/src/domain/hook-cue.ts` (`HookCue.image?`, `HookCue.count?`), `render/src/domain/hook-binder.ts` (copy onto the cue). Tests: `hook-binder.test.ts`.

Schema (exact):

```json
"image": { "type": "string", "minLength": 1, "maxLength": 1024,
  "description": "Optional picture over the hook text: an emoji (💰) or an absolute path to a PNG, JPG or WebP (a cut-out PNG looks best). It pops in first." },
"count": { "type": "object", "additionalProperties": false, "required": ["to"],
  "description": "Optional big number over the hook text that counts up while the card enters, e.g. { \"to\": 7271947, \"prefix\": \"₹\", \"grouping\": \"indian\" }.",
  "properties": {
    "from": { "type": "number", "description": "Start value; default 0." },
    "to": { "type": "number", "description": "The value it lands on, as spoken." },
    "prefix": { "type": "string", "maxLength": 3, "description": "Before the number, e.g. ₹ or $." },
    "suffix": { "type": "string", "maxLength": 6, "description": "After the number, e.g. %, +, x." },
    "grouping": { "enum": ["western", "indian", "none"], "description": "Digit groups: 1,234,567 (western, default), 12,34,567 (indian) or none." } } }
```

**Interfaces:**

- `HookCue.image?: { kind: 'emoji'; code: string } | { kind: 'file'; path: string }` (emoji resolved with viz's exported `emojiCode`; a string that is neither an emoji nor an absolute image path → `SLOT_INVALID` error at `style.slots.hook.image`).
- `HookCue.count?: HookCount` (Task 7) with `from` defaulted to 0 and `grouping` to `'western'`.
- Errors: `count.to` not finite → `SLOT_INVALID`; `|to| ≥ 1e12` → `SLOT_INVALID` "too long for the card".

- [ ] **Step 1: Failing tests** — `image emoji → kind emoji code 1f4b0`; `image /abs/x.png → kind file`; `image "money" → SLOT_INVALID`; `count defaults from 0 and western`; `slot without image/count → cue deep-equal to today's`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(render,styles): hook image and count slots`.

---

### Task 9: #13 header layout, shrink-to-fit and placement

**Design (mockup card 13):** above the hook text: image (pops in 0–350 ms with named `pop`, ≤ 1.12), then the number on a plate (counts 150–1300 ms, fades in over the first 150 ms), then the hook text as today. Number plate uses the hook palette: plate colour = `colors.plate`, number colour = `colors.accent ?? colors.text`. All header parts fade out with the hook's own exit.

**Files:** Create `render/src/domain/hook-header.ts`, `hook-header.test.ts`. Modify `hook-position.ts` (`extraTopPx`), `application/hook-scene.ts` (`HookPlacer.place` also returns the header layout).

**Interfaces:**

- Design sizes (1080×1920 design px): image side 240, number text 150 px, number plate pad 20/12, gaps 24. Minimum scale 0.6.
- `layoutHookHeader(input: { image: boolean; count: boolean; textTopY: number; safeTop: number; scale?: number }): HookHeaderLayout | undefined` — boxes for image and number stacked upward from `textTopY − gap`; `undefined` when neither is set.
- `fitHookHeader(...)`: scale = min(1, room / needed); below 0.6 drop the image (issue `HOOK_HEADER_DROPPED`, warning, path `style.slots.hook.image`, hint "Use a shorter hook (fewer lines) to keep the picture."); if the number alone still does not fit at 0.6, drop it too (same code, path `…count`).
- `HookPlaceInput.extraTopPx?: number` — header height above the block; the face, caption and cover checks use top = centre − half − extraTopPx. Absent → today.
- `hookHeaderFrame(layout, cue, localMs, visibleMs, fontPx): DisplayList` — image item + rect plate + text item, with entrance/exit as above; number text measured at its **final** string so the plate width never changes while counting.

- [ ] **Step 1: Failing tests**
  - `image and count stack above the text, image highest`.
  - `three lines + image + count: image dropped, HOOK_HEADER_DROPPED` — text top at safe top + 200 → result has count only and one warning.
  - `shrinks before dropping` — room 80 % of needed → scale 0.8, nothing dropped.
  - `extraTopPx moves auto off a face the header would cover` (hook-position test).
  - `number never passes to; frame at hook end shows the final string`.
  - `pop scale ≤ 1.12 at every 10 ms sample`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(render): hook header layout and count-up frames`.

---

### Task 10: #13 drawing the header and checking the image

**Files:**

- Create `render/src/application/passes/hook-header-pass.ts` (+ test). Model it on `EmojiPass`: per frame, ask `hookHeaderFrame`, paint with `DisplayListPainter`, reuse the region when the list is unchanged.
- Modify `frame-passes.ts` `passList`: insert right after `new CuePass(input.surface, input.cues, 'front')` (in front of the speaker and visuals, under emojis and captions). `render-scene.ts`: file images through the existing `images: ImageSource`; emoji images through `EmojiImages.load([code])` (already used for pops). Missing image → draw without it and report `HOOK_IMAGE_MISSING` (warning) in the render result.
- Create `mcp/src/domain/hook-image-issues.ts` (+ test): `hookImageIssues(plan, exists: (path) => boolean): PlanIssue[]` → `HOOK_IMAGE_MISSING` when a file image does not exist or is not .png/.jpg/.jpeg/.webp; emoji image with the emoji pack not installed → `HOOK_IMAGE_MISSING` with hint `install_assets emoji:noto`. Wire in `application/craft-checks.ts` next to `coverIssues` (not `plan-edit.ts`, which Phase 2 also edits).

- [ ] **Step 1: Failing tests** — pass: `no header on the cue → pass not created` (passList length unchanged); `header drawn only inside the hook's visible range`; `missing image → number still drawn, HOOK_IMAGE_MISSING once`. mcp: `missing file → HOOK_IMAGE_MISSING`; `emoji with pack installed → none`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(render,mcp): draw the hook picture and count-up`.

---

### Task 11: Docs, full check, end-to-end

**Files:** `styles/mural/GUIDE.md` (caption presets table: four new rows; hook section: `image`, `count`, one line that `auto` keeps the cover in crop; issue table: update the `HOOK_COVERS_FACE` and `COVER_OUTSIDE_CROP` rows, add `HOOK_HEADER_DROPPED`, `HOOK_IMAGE_MISSING`), `skills/reelsmith-captions/SKILL.md` (small-plain, shapes need `captions.emphasis`, `emojiPlacement`), `docs/progress.md`.

- [ ] **Step 1:** Write the docs. Keep GUIDE growth under ~1.5 KB; rebase on Phase 2 first if it has merged.
- [ ] **Step 2:** `pnpm check` → all green. Report the output honestly; known flaky tests are listed in memory `flaky-ci-tests`.
- [ ] **Step 3:** `pnpm build`, then Jupitrr end-to-end through MCP: analyze → plan with hook `{text, image:"💰", count:{to:7271947,prefix:"₹",grouping:"indian"}}` + preset `tape` + emphasis words → plan_edit (expect no hook-position loop) → render with `emojis:"auto", emojiPlacement:"caption"` → `look` at `atMs: [0, 400, 1300, <a key word>, <last frame>]`. Second render with `small-plain`. Compare with mockup cards 13, 14, 15, 29. Save before/after stills for the user.
- [ ] **Step 4:** Clean scratch renders.
- [ ] **Step 5: Commit** `docs: Phase 6 captions and hook in GUIDE, captions skill, progress`.

---

## Open points for the lead (decide at plan review)

1. **Task 1 moves existing `auto` hooks.** A 2- or 3-line hook with `auto` that used `upper` will now sit a little lower (inside the crop). Intended, but it is a visible change to existing plans; it will show in the final golden run.
2. **Emoji at the line end, not right after the word** (Task 6), to never cover the next word.
3. **Shapes only on key words** (`captions.emphasis`), growing in when the word is said (Task 3), not on every spoken word.
4. **Hook image accepts emoji and file paths now**; Lucide icons join after Phase 3 builds icon refs.
5. **Frame 0 (the cover):** today's hook text is invisible on frame 0 (its Lottie fades in from 0 % opacity), so the header follows the same entrance. Making frame 0 show the finished card would be a separate change; not in this plan.
