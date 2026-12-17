# Motion Phase 4: New Visual Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add eight data-visual templates the agent can pick (bar-race, countdown, poll, social-proof, search-bar, quote-card, hype-meter, device-frame), each drawn entirely by the engine from plain data.

**Architecture:** Each template is a folder under `packages/viz/src/templates/` built with `defineTemplate` (`src/domain/template.ts`), following `.claude/skills/add-visual-template/SKILL.md`. Templates are pure: data + `FrameContext` → display items. They time themselves from `ctx.motion` like today's templates (values land on the stressed word, `settleMs`); the shared wrapper (`application/visual-frame.ts`) keeps doing entry, exit, backdrop and the motion-family entrance. Only one piece leaves viz: a `COUNTDOWN_COMPRESSED` warning in `packages/mcp`, because only mcp knows a visual's real length when the plan is checked.

**Tech Stack:** TypeScript strict, zod, d3-scale, vitest, pnpm workspaces. No new dependencies.

**Spec:** `~/reelsmith-paused/plans/motion-master-plan.md` (Phase 4 table, "Safety rules"), mockups `~/Desktop/Reelsmith-Motion-Concepts.html` cards 22–28, handoff `~/reelsmith-paused/MOTION-HANDOFF.md`.

## Global Constraints

- Absent = today: no existing template, proof hash or golden frame changes. `packages/viz/test/proof/absent-snapshot.json` is never regenerated; new proof cases go in a separate list that the snapshot does not read.
- No change to `packages/schema`. No new dependency. No emoji or icon assets (those arrive in Phase 3); hearts, magnifier, dots and quote marks are drawn as paths or plain text.
- Overshoot only through the named `pop` entrance (`applyEntrance(..., name: 'pop')`, peak ≤ 1.12). Bars, fills, rings and numbers never overshoot: use `easedProgress` (cubic-out) or linear time.
- No random motion: every "scatter" (hearts) comes from a fixed table.
- Text only through `textBlock`, never below `ctx.minTextPx`; numbers through `formatForSpeech` / `formatLike`; colours only theme tokens or `#rrggbbaa`; one item in `accent` per frame (hearts and browser dots use literal colours).
- Never draw a real brand: no Google, X, Instagram or Apple marks or names in any template. The search bar and browser frame are generic.
- Exits stay shorter than entrances: templates add no exit motion of their own.
- Text caps live in the slot schema with an error the agent can act on (project convention), not silent clipping.
- Code standards: functions ≤ 40 lines, files ≤ 300 lines, named exports only, domain pure. Split a template's pieces into sibling files when it nears 300 lines.
- Edits outside `packages/viz`: only `packages/mcp/src/domain/countdown-issues.ts` (new) and one line in `packages/mcp/src/application/plan-edit.ts`. Phase 1 is editing mcp checks in parallel; keep that line small. No GUIDE.md or skill edits (agents learn templates from `list_assets`, which reads `listTemplates()`).
- Tests on Jupitrr clip only (`~/Movies/Reelsmith/test-media/jupitrr-person.mp4`); never talking-head-01; never commit media. Don't run `golden:run` while the Phase 1 session runs it.

## Decisions made in this plan (for review)

1. **Timing comes from the words, not `data.actions`.** Phase 4 templates settle on the stressed word like today's templates. Word-timed `actions` join templates in Phase 2/3; adding them here would double the surface.
2. **bar-race with one frame is an error** ("for one set of values use comparison-bars"), not a silent switch to another template. The agent can act on it; a hidden template swap surprises.
3. **Over-long text is a schema error** (comment 120, quote 160, query 60 chars). The only text that scrolls is a search query wider than the bar (it shows its tail, like a real search box).
4. **Hearts and the meter tip are drawn shapes**, not emoji. The 🔥 flame in mockup #27 waits for Phase 3 glyphs.
5. **device-frame does not check a recording's shape.** viz cannot read files; the media is cover-cropped (never stretched) and the `summary` tells the agent: phone frame for portrait recordings, browser for landscape. A video shorter than the visual holds its last frame (already the `ClipFrames` port contract, `packages/render/src/ports/clip-frames.port.ts`).
6. **quote-card and hype-meter are two templates** (two folders), as the master plan names them.

## Review Focus

1. **bar-race with tied values**: bars must not flicker between ranks. Ties keep the order of `items`. Task 6 pins it.
2. **countdown on a short visual**: 10 s counted inside a 3 s visual must still reach the end label before the fade-out, never cut off mid-count. Task 4 pins it.
3. **poll whose percents add to 99 or 101** (rounded data from a real poll): no warning within ±1; bars still drawn as given. Task 3 pins it.
4. **search-bar query wider than the bar**: text must stay inside the bar (no `OUTSIDE_SAFE_AREA`, no `TEXT_TOO_LONG`), showing the end of the query. Task 7 pins it.
5. **social-proof likes hearts near the frame edge**: floating hearts must stay inside `ctx.box` at every frame, or the safe-area check fails on 16:9 and split. Task 8 pins it.

---

### Task 1: quote-card (plus the Phase 4 proof list)

**Files:**

- Create: `packages/viz/src/templates/quote-card/{slots.schema.ts,quote-card.template.ts,index.ts,quote-card.test.ts}`
- Create: `packages/viz/test/proof/proof-visuals-p4.ts`
- Modify: `packages/viz/test/proof/proof-visuals.ts` (export `spokenWords` and `spec`, no other change)
- Modify: `packages/viz/test/proof/proof-frames.test.ts` (iterate `[...PROOF_CASES, ...P4_PROOF_CASES]`)
- Modify: `packages/viz/src/templates/catalog.ts`, `catalog.test.ts` (folder list), `packages/viz/README.md` (templates table row)

**Interfaces:**

- Produces: `export const P4_PROOF_CASES: ProofCase[]` in `proof-visuals-p4.ts`; every later task appends one case. `snapshotRequests()` keeps reading only `PROOF_CASES`.
- Produces: `QuoteCardSlots = z.strictObject({ quote: slotText(160), author: slotText(40).optional() })`; error on quote: "a quote card holds at most 160 characters; cut it to the line the speaker reads".
- Template: id `quote-card`, layouts `['full-screen', 'behind-speaker', 'split']`, summary "A pull quote that lights up word by word under a big quote mark. Data: quote (≤ 160 chars), author?". Example: `{ quote: 'Ship small. Ship daily. Let users tell you what is next.', author: 'A founder' }`.

- [ ] **Step 1: Write the failing tests** (`quote-card.test.ts`, helpers from `test/support/frames.ts`):
  - `reveals the quote word by word and is fully lit by the stressed word`: at `SETTLE_AT_MS` every quote line has a bright item whose text equals the full line; at 1200 ms the bright text of line 1 is a strict word-prefix of the line (ends at a word boundary).
  - `keeps a dim copy of every line under the lit words`: each line appears once with `opacity` 0.25 and once at full opacity with the same `x`, `y`, `align: 'left'`.
  - `draws the quote mark in accent and nothing else in accent`.
  - `rejects a quote over 160 characters` → `SLOT_INVALID` at `data.quote`.
- [ ] **Step 2: Run** `pnpm vitest run --project unit packages/viz/src/templates/quote-card` → FAIL (template not registered).
- [ ] **Step 3: Implement.** Lines come from one `textBlock` (left aligned, `displayFont`, `maxLines: 5`, preferred `ctx.bodyPx * 1.3`). Reveal progress is linear from `ENTRY_MS` to `ctx.motion.settleMs`; the lit word count is `ceil(p × words)`, split across lines in order. The quote mark is a text item `“` in `displayFont` at 2.2× the quote size, colour `accent`. Author line `— {author}` in `bodyFont`, colour `text`, opacity 0.7. Centre the whole block vertically in `ctx.box`. Add the proof case (`spokenWords('my favourite advice ship small ship daily', 6)`), the catalog line, the folder in `catalog.test.ts`, the README row.
- [ ] **Step 4: Run** the quote-card test, `packages/viz/test/contract`, `packages/viz/test/proof`, `src/templates/catalog.test.ts` → PASS (absent snapshot still green).
- [ ] **Step 5: Commit** `feat(viz): quote-card template`.

### Task 2: hype-meter

**Files:** Create `packages/viz/src/templates/hype-meter/*` (same four files); modify catalog, catalog test, README, `proof-visuals-p4.ts`.

**Interfaces:**

- Produces: `HypeMeterSlots = z.strictObject({ label: slotText(24), value: numberSlot.refine(v => v >= 0 && v <= 100, { error: 'value is a share of the meter, 0–100' }) })`.
- Template: id `hype-meter`, layouts `['full-screen', 'lower-plate', 'behind-speaker', 'split']`, summary "A meter that fills to a level with a warm gradient. Data: label, value (0–100)". Example `{ label: 'Hype', value: 90 }`.

- [ ] **Step 1: Failing tests:** `fills to value by the stressed word, never past it` (fill width at `SETTLE_AT_MS` = track width × 0.9 ± 1 px; sampled every 40 ms the fill width never exceeds that); `fill uses the neutral→accent gradient, angle 0`; `value 0 draws only the track and label`; `value 101 is SLOT_INVALID`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Label (`textBlock`, `bodyFont`) above a track rect (`neutral`, opacity 0.35, radius = height / 2, height = `ctx.bodyPx * 0.8`, width = `ctx.box.width`). Fill rect width = track × value/100 × `ctx.motion.value`, `fill: 'accent'`, `gradient: { from: 'neutral', to: 'accent', angleDeg: 0 }`, skipped under 1 px. Tip: circle path (`circlePathData`) at the fill end, radius = track height × 0.75, fill `text`. Proof case, catalog, README.
- [ ] **Step 4: Run** template, contract, proof, catalog tests → PASS.
- [ ] **Step 5: Commit** `feat(viz): hype-meter template`.

### Task 3: poll

**Files:** Create `packages/viz/src/templates/poll/*`; modify catalog, catalog test, README, proof list.

**Interfaces:**

- Produces: `PollSlots = z.strictObject({ question: slotText(60), options: z.array(z.strictObject({ label: slotText(24), percent: numberSlot.refine(v => v >= 0 && v <= 100), highlight: highlightSlot })).min(2).max(4), votes: z.int().min(0).optional() })` with a refine: sum of percents > 0 ("at least one option needs a share above 0").
- `check`: `checkOneHighlight(options, 'data.options')` plus warning `POLL_TOTAL_NOT_100` at `data.options` when `|sum − 100| > 1`: message "The options add up to {sum}%; the bars are scaled so they add up to 100%", hint "Give each option's share of the votes so they add up to 100.".
- Template: id `poll`, layouts `['full-screen', 'behind-speaker', 'split']`, summary "A poll: 2–4 options fill to their share and the winner lights up. Data: question, options[{label, percent, highlight?}], votes?". Example: Rent 62, Buy 31, Depends 7, votes 12480.

- [ ] **Step 1: Failing tests:** `fills each option to its share by the stressed word` (fill widths proportional to 62:31:7); `colours the winner accent only after values land` (at 1200 ms no fill is accent; at `SETTLE_AT_MS + 1` the Rent fill is accent); `has no winner when the top shares tie and none is highlighted` (50/50 → no accent fill); `a highlighted option wins over the largest`; `warns when percents add to 90 and scales bars to 100`; `no warning at 99 or 101` (Review Focus 3); `votes count up and read "12.5K votes"` at settle.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Question via `withTitle`-style `textBlock` at top (`displayFont`, up to 2 lines). Each option is a track rect (`neutral`, opacity 0.25, radius) with a fill rect growing to `percent / sum` of the track, staggered by `staggerOffset(ctx.motion.timing, i, n)` and landing at `settleMs`; label left inside the track, percent (`formatLike`, unit `%`) right inside it. Winner = highlighted option, else the unique max, else none; its fill turns `accent` from `settleMs` (a colour switch, not motion). Votes line under the options: `${formatLike(votes × ctx.motion.value, votes)} votes`, `bodyFont`, opacity 0.7. Report `TOO_DENSE` when rows are shorter than `ctx.minTextPx × 1.3`. Proof case, catalog, README.
- [ ] **Step 4: Run** template, contract, proof, catalog → PASS.
- [ ] **Step 5: Commit** `feat(viz): poll template`.

### Task 4: countdown (viz)

**Files:** Create `packages/viz/src/templates/countdown/{slots.schema.ts,countdown.template.ts,countdown-timing.ts,countdown-timing.test.ts,index.ts,countdown.test.ts}`; modify catalog, catalog test, README, proof list, `packages/viz/src/index.ts` (export `countdownTiming`).

**Interfaces:**

- Produces: `CountdownSlots = z.strictObject({ from: z.int().min(1, { error: 'count from at least 1 second' }).max(60, { error: 'count at most 60 seconds; a reel moment is short' }), label: titleSlot, end: slotText(12).default('GO') })`.
- Produces (exported from viz index, used by Task 5): `countdownTiming(motion: { readonly durationMs: number; readonly exitStartMs: number; readonly spoken?: readonly SpokenWord[] }, from: number): { readonly startMs: number; readonly tickMs: number; readonly compressed: boolean }` in `countdown-timing.ts`. `startMs` = first spoken word's local start (0 if none); room = `exitStartMs − startMs − END_HOLD_MS` (`END_HOLD_MS = 500`); `tickMs = min(1000, max(120, room / from))`; `compressed = tickMs < 1000`.
- Template: id `countdown`, layouts `['full-screen', 'lower-plate', 'behind-speaker', 'split']`, summary "A ring that empties as the seconds count down, then an end word. Data: from (1–60 s), label?, end? (default GO)". Example `{ from: 5, label: 'Launch in' }`.

- [ ] **Step 1: Failing tests** (`countdown-timing.test.ts`): 5 s in a 9 s visual → tickMs 1000, not compressed; 10 s in a 3 s visual → compressed, `startMs + 10 × tickMs ≤ exitStartMs − 500` (Review Focus 2); no spoken words → startMs 0. (`countdown.test.ts`): `shows from, then counts down one number per tick`; `shows the end word in accent once the count reaches 0` and no number is accent; `ring trim end equals the share of time left`; `every number is sized for the widest of from and end, so the font never changes mid-count`; `from: 0 is SLOT_INVALID`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Optional label on top (`textBlock`), ring below as in `progress-ring` (track circle `neutral` 0.35 + arc path with `trim: { start: 0, end: left }` in colour `text`; only the end word is `accent`, so one item is accent). Current number `n = from − floor((localMs − startMs) / tickMs)`, clamped to `[0, from]`; before `startMs` show `from`. Each number and the end word arrive through `applyEntrance({ items, name: 'pop', localMs: msSinceTick, durationMs: tickMs, box })`. Size the centre text once with `textBlock` on the longer of `String(from)` and `end`, then swap the text. Proof case, catalog, README, index export.
- [ ] **Step 4: Run** countdown tests, contract, proof, catalog → PASS.
- [ ] **Step 5: Commit** `feat(viz): countdown template`.

### Task 5: COUNTDOWN_COMPRESSED warning (mcp)

**Files:** Create `packages/mcp/src/domain/countdown-issues.ts`, `countdown-issues.test.ts`; modify `packages/mcp/src/application/plan-edit.ts` (one spread line next to `...visualStepIssues(plan, stored.analysis)`); add one case to `packages/mcp/test/tools/plan-edit.test.ts`.

**Interfaces:**

- Consumes: `countdownTiming` (Task 4), `visualActiveRange` and `EXIT_MS` from `@reelsmith/viz` (both already exported; `durationMs` = range length, `exitStartMs` = `durationMs − EXIT_MS`, `spoken` = the anchor's shown words in local ms), `buildTimeline` from `@reelsmith/schema`.
- Produces: `countdownIssues(plan: EditPlan, analysis: Analysis): PlanIssue[]`. For each visual with `template === 'countdown'` and a valid integer `data.from`: window = output range of the anchor's shown words; `exitByMs` = next visual's window start minus lead, if any; when `compressed`, a `warning` `COUNTDOWN_COMPRESSED` at `visuals[i].data.from`: message "{from} seconds are counted in {seconds} s, so each number shows for {tickMs} ms", hint "Anchor the countdown on more words, or count from a smaller number.". Returns `[]` (and builds no timeline) when no countdown is present.

- [ ] **Step 1: Failing tests:** warns for `from: 10` anchored on 4 words (~1.2 s); silent for `from: 3` on 4 s of words; silent with no countdown; malformed `data.from` is skipped (left to the slot check). plan-edit test: the warning appears and the plan still saves (warnings never block).
- [ ] **Step 2: Run** `pnpm vitest run --project unit packages/mcp/src/domain/countdown-issues` → FAIL.
- [ ] **Step 3: Implement** and wire the one line in `plan-edit.ts`.
- [ ] **Step 4: Run** the test and `packages/mcp/test/tools/plan-edit.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(mcp): warn when a countdown is squeezed into a short visual`.

### Task 6: bar-race

**Files:** Create `packages/viz/src/templates/bar-race/{slots.schema.ts,bar-race.template.ts,race-state.ts,race-state.test.ts,index.ts,bar-race.test.ts}`; modify catalog, catalog test, README, proof list.

**Interfaces:**

- Produces: `BarRaceSlots = z.strictObject({ title: titleSlot, unit: unitSlot, items: z.array(z.strictObject({ label: slotText(20), highlight: highlightSlot })).min(2).max(8, { error: 'at most 8 bars stay readable while they move' }), frames: z.array(z.strictObject({ label: slotText(12), values: z.array(numberSlot.refine(v => v >= 0, { error: 'must not be negative' })) })).min(2, { error: 'a race needs 2–10 frames; for one set of values use comparison-bars' }).max(10) })` with a refine: every `frames[k].values.length === items.length` (error at `frames[k].values`: "give one value per item, in the order of items").
- `check`: `checkOneHighlight(items, 'data.items')`.
- Produces (pure, `race-state.ts`): `raceState(data: BarRaceData, position: number): { readonly values: number[]; readonly ranks: number[]; readonly frameLabel: string }` where `position` runs 0…frames−1. Values interpolate linearly between frame ⌊p⌋ and ⌈p⌉. Rank of each bar interpolates from its rank in frame ⌊p⌋ to its rank in ⌈p⌉ with cubic-out on the fraction. Ranks sort by value descending; **ties keep `items` order** (stable sort). `frameLabel` = label of the nearest frame.
- Template: id `bar-race`, layouts `['full-screen', 'behind-speaker', 'split']`, summary "Bars that grow and overtake each other across 2–10 frames (years, months); one highlighted. Data: title?, unit?, items[{label, highlight?}], frames[{label, values[]}]". Example: 4 items, 4 frames (2021–2024), the highlighted item overtakes one rival.

- [ ] **Step 1: Failing tests** (`race-state.test.ts`): position 0 and frames−1 give the exact frame values; at 0.5 the values are the midpoints; an overtaking bar's rank moves strictly between its two ranks; tied values keep items order and never swap mid-frame (Review Focus 1). (`bar-race.test.ts`): `holds the last frame from exitStartMs − 600 ms` (texts equal the last frame's values via `formatForSpeech`); `the frame label shows the current frame`; `only the highlighted bar is accent` (largest at the end when none marked); `one frame is SLOT_INVALID with the comparison-bars hint`; `a values list of the wrong length is SLOT_INVALID at data.frames[1].values`; `8 bars in behind-speaker reports TOO_DENSE`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `position = (frames − 1) × clamp01(localMs / raceEndMs)`, linear, with `raceEndMs = max(ctx.motion.settleMs, ctx.motion.exitStartMs − 600)`. Row slot y = `body.y + rank × rowHeight` (fractional rank moves the bar smoothly). Bar length on a `scaleLinear` against the current frame's max (so the leader fills the width). Label above or inside the bar as in `comparison-bars`; value text right of the bar via `formatForSpeech(value, unit)` sized for the largest final value. Frame label large in the box's bottom-right, `displayFont`, colour `text`, opacity 0.35. Draw bars in a fixed `items` order (only y changes), so the display list never reorders.
- [ ] **Step 4: Run** → PASS (template, contract, proof, catalog).
- [ ] **Step 5: Commit** `feat(viz): bar-race template`.

### Task 7: search-bar

**Files:** Create `packages/viz/src/templates/search-bar/{slots.schema.ts,search-bar.template.ts,query-tail.ts,query-tail.test.ts,index.ts,search-bar.test.ts}`; modify catalog, catalog test, README, proof list.

**Interfaces:**

- Produces: `SearchBarSlots = z.strictObject({ query: slotText(60), suggestions: z.array(slotText(60)).max(3, { error: 'at most 3 suggestions' }).optional() })`.
- Produces: `queryTail(text: string, sizePx: number, maxWidth: number): string` — the text when it fits (by `estimateTextWidth`), else `'…'` plus the longest grapheme tail that fits.
- Template: id `search-bar`, layouts `['full-screen', 'behind-speaker', 'split']`, summary "A plain search box that types a query, then 0–3 suggestions drop in and the first lights up. Data: query, suggestions?". Example: `{ query: 'best AI agent for coding', suggestions: ['best AI agent for coding free', 'best AI agent for coding 2026'] }`.

- [ ] **Step 1: Failing tests:** `queryTail` keeps short text, cuts a long one to `…` + a tail that fits, never splits a grapheme (Devanagari sample). Template: `types the query by the stressed word` (at 1200 ms a strict prefix, at `SETTLE_AT_MS` the whole query); `suggestions appear only after the query is typed` (none drawn before settle, all by settle + 3 × itemInMs); `the first suggestion gets the accent row`; `no suggestions draws only the bar`; `a 60-character query stays inside the bar on 16:9 and split without TEXT_TOO_LONG` (Review Focus 4); no text contains "Google".
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Bar: rect `#ffffffff`, radius = height / 2, height = `ctx.bodyPx × 1.8`, full box width. Magnifier: circle path + short line path, stroke `#5f6368ff`. Query text `#202124ff`, `bodyFont`, left aligned after the icon; typing is linear from `ENTRY_MS` to `settleMs` with `typeText` (`domain/type-on.ts`), then `queryTail` on what is shown. A caret (thin rect `#1a73e8ff`) only while typing, no blinking. Suggestions: a white panel under the bar, one row per suggestion with a small magnifier, each fading in on `staggerOffset` after `settleMs`; row 1's background rect is `accent` at opacity 0.2 from `settleMs + itemInMs`. Proof case, catalog, README.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(viz): search-bar template`.

### Task 8: social-proof

**Files:** Create `packages/viz/src/templates/social-proof/{slots.schema.ts,social-proof.template.ts,comment-pieces.ts,counter-pieces.ts,heart-pieces.ts,index.ts,social-proof.test.ts}`; modify catalog, catalog test, README, proof list (one case per kind).

**Interfaces:**

- Produces: `SocialProofSlots = z.discriminatedUnion('kind', [Comment, Followers, Likes])` with
  - `Comment = z.strictObject({ kind: z.literal('comment'), handle: slotText(30), text: slotText(120, error 'a comment holds at most 120 characters; quote the part that matters'), avatar: imagePathSlot(...).optional() })`
  - `Followers = z.strictObject({ kind: z.literal('followers'), from: z.int().min(0), to: z.int().min(0), label: slotText(16).default('followers'), milestone: slotText(24).optional() })`
  - `Likes = z.strictObject({ kind: z.literal('likes'), count: z.int().min(0), label: slotText(16).default('likes') })`
- `commentPieces(data, ctx): DisplayItem[]`, `counterPieces(data, ctx): DisplayItem[]`, `heartPieces(ctx, box: Box): DisplayItem[]` (hearts from a fixed table of 9 `{ dx, delayMs, scale }`).
- Template: id `social-proof`, layouts `['full-screen', 'lower-plate', 'behind-speaker', 'split']`, summary "Social proof: a viewer comment card, a follower count ticking to a milestone, or a like count with floating hearts. Data: kind comment {handle, text, avatar?} | followers {from, to, label?, milestone?} | likes {count, label?}". Example: a comment.

- [ ] **Step 1: Failing tests:** comment: `draws handle and wrapped text on a white card`, `uses a round avatar image when given (image.radius = half its size), a gradient circle otherwise`, `121 characters is SLOT_INVALID`. followers: `counts from→to by the stressed word` (`formatLike`), `shows the milestone text in accent once reached`, `counting down (to < from) counts down and never shows the milestone`. likes: `count ticks up by settle`, `hearts rise and fade after settle, the same every run`, `every heart stays inside ctx.box at every 40 ms on 9:16, 16:9 and split` (Review Focus 5). Unknown kind → `SLOT_INVALID` at `data.kind`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Comment card: rect `#ffffffff` radius, avatar 2.2 × `bodyPx` (image with `radius` and `cover`, or rect with `gradient` `{ from: 'accent', to: 'neutral', angleDeg: 135 }` and radius = half), handle bold (`displayFont`, `#111111ff`), text `bodyFont` up to 3 lines. Counter pill: rect `background`, text `"{formatLike(n, to)} {label}"`, switching to `milestone` in `accent` at `settleMs` when `to ≥ from` and `milestone` is set. Likes: the same pill plus hearts (`path`, a two-arc heart, fill `#ff3b5cff`) rising `0.6 × box.height` over 1400 ms each, opacity `1 − p`, x sway `sin(i × 2 + p × 4) × 0.04 × box.width`, start x clamped so the sway stays in the box. Proof cases, catalog, README.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(viz): social-proof template`.

### Task 9: device-frame

**Files:** Create `packages/viz/src/templates/device-frame/{slots.schema.ts,device-frame.template.ts,browser-chrome.ts,phone-chrome.ts,index.ts,device-frame.test.ts}`; modify catalog, catalog test, README, proof list (browser + image, phone + video).

**Interfaces:**

- Produces: `DeviceFrameSlots = z.strictObject({ device: z.enum(['browser', 'phone'], { error: 'device must be "browser" or "phone"' }), media: <path ending .jpg/.jpeg/.png/.webp/.mp4/.mov/.m4v, error names both kinds>, startMs: z.int().min(0).max(3_600_000).optional(), url: slotText(40).optional(), scroll: z.number().min(0).max(1).optional(), click: z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional() })` with refines: `url` only for browser ("a phone frame has no address bar; drop url"), `startMs` only for a video, `scroll` only for an image ("a recording scrolls by itself; drop scroll").
- `browserChrome(screen: Box, ctx, url?): { items: DisplayItem[]; content: Box }`, `phoneChrome(outer: Box, ctx): { items: DisplayItem[]; content: Box }`.
- Template: id `device-frame`, layouts `['full-screen', 'split']`, summary "A screenshot or screen recording inside a clean browser or phone frame, with an optional slow scroll (images) and a click ripple. Use phone for portrait recordings, browser for landscape. Data: device, media, startMs?, url?, scroll? (0–1), click? {x, y}". Example: browser, `/clips/pricing.png`, url `example.com/pricing`, scroll 0.3, click `{ x: 0.5, y: 0.4 }`.

- [ ] **Step 1: Failing tests:** `browser: top bar with three dots and the url, content image below with cover crop`; `phone: rounded body and a notch; content radius > 0`; `an image scrolls cover.y from 0 to scroll by the stressed word, never past it`; `a video uses frameMs = startMs + localMs and has no cover.y motion`; `the click ripple appears at the click point after settle and fades`; `url on a phone and scroll on a video are SLOT_INVALID`; `the url text is ≥ minTextPx on 9:16 and 16:9` (contract covers it, assert once explicitly).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Browser: outer rect `#ffffffff` radius; top bar rect `#eceff1ff` sized to fit `url` at `ctx.minTextPx`; dots as circle paths `#ff5f57ff`, `#febc2eff`, `#28c840ff`; address pill rect `#ffffffff` with url text `#555555ff`. Phone: body rect `#111111ff` radius 12% of width, screen inset, notch pill. Content: `image` item filling `content` with `cover: { zoom: 1, x: 0.5, y: scroll × ctx.motion.value }` (image) or `frameMs` (video), `radius` matching the frame. Ripple: circle path stroke `accent`, radius growing 0.3→1.3 × `bodyPx` and opacity 1→0 over 800 ms from `settleMs`; cursor dot `#1a73e8cc` moving in to the click point over the 600 ms before settle. Proof cases, catalog, README.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(viz): device-frame template`.

### Task 10: Release, full checks and end-to-end look

**Files:** Create `.changeset/viz-motion-p4-templates.md` (`@reelsmith/viz` minor, `@reelsmith/mcp` patch); modify `docs/progress.md` (MO-4 row) only at merge time.

- [ ] **Step 1:** `pnpm check` → all green. Fix any lint (function/file length) findings by splitting files, not by disabling rules.
- [ ] **Step 2:** Proof SVGs: `VIZ_PROOF_DIR=packages/viz/test/proof/out pnpm vitest run --project unit packages/viz/test/proof` → open the 16 new SVGs (8 templates × 9:16/16:9), compare with mockup cards 22–28, attach to the report.
- [ ] **Step 3:** Golden (only when the Phase 1 session is not running it): `REELSMITH_MODELS_DIR=$PWD/models pnpm golden:run --set smoke` → same results as `main` (the 4 known SSIM failures only). Then `pnpm build` so `dist` is this branch.
- [ ] **Step 4:** End-to-end on the Jupitrr clip through a fresh MCP server from `packages/mcp/dist/main.js`: one plan with all 8 templates on `full-screen` (plus one `split`), `plan_edit` (expected: only intended warnings, including `COUNTDOWN_COMPRESSED` on a deliberately short countdown), `render`, `look` at each visual's settle time and at `atMs: 0`. Check text sizes, the one-accent rule and the hearts by eye; stills go in the report.
- [ ] **Step 5:** Clean golden output, scratch renders and proof `out/`. Report "ready to merge" and wait for Nanak's go; rebase on `origin/main` first if Phase 1 merged; wait for main's CI to be green before merging.
