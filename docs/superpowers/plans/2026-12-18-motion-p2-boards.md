# Motion Phase 2: boards that build up — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One board stays on screen and changes on spoken words: values revealed from "?", the side being talked about lit while the other dims, winner green and loser red, a difference pill, a title change — on `versus`, `comparison-bars`, `short-list`, `steps-list` and a new `build-up-table`; long stepped boards allowed; visual starts and action times land on the music beat.

**Architecture:** The agent writes only `data.actions` (Phase 0's `actionsSlot`: `{ atWord, do, target?, text? }`). A pure shared helper (`layout/step-effects.ts`) turns the actions reached so far into a per-target state; each template reads that state when it draws. Absent `actions` = today's frame, byte for byte. Beat snap moves times in render's visual timing, from beats mcp already computes.

**Tech Stack:** TypeScript strict, zod, vitest; packages viz (templates), render (theme palettes, visual timing), mcp (beats → render, plan checks), schema (split limit, lead-approved).

**Spec:** `~/reelsmith-paused/plans/motion-master-plan.md` → "Phase 2" and "Safety rules"; mockups `~/Desktop/Reelsmith-Motion-Concepts.html` cards "1 · 2 · 4", "3", "32"; handoff `~/reelsmith-paused/MOTION-HANDOFF.md`.

## Global Constraints

- Absent = today: with no `data.actions` every existing template draws identical items. NEVER regenerate `packages/viz/test/proof/absent-snapshot.json`; new proof cases go in a separate `P2_PROOF_CASES` list.
- `packages/schema` changes only in Task 8, only after Nanak's go in this session.
- Overshoot only in the named `pop` (≤ 1.12); values, bars and fills never overshoot (`easedProgress`).
- Text only through `textBlock`, never below `ctx.minTextPx`; numbers through `formatForSpeech` / `formatLike`; colours only theme tokens or `#rrggbbaa`.
- Dimmed = opacity 0.35. Action changes ease over `motion.timing.itemInMs`.
- Warnings never block a render. Beat window 120 ms (`BEAT_WINDOW_MS`).
- Functions ≤ 40 lines, files ≤ 300, named exports, domain pure.
- Shared files with Phase 6 (rebase carefully): `styles/mural/GUIDE.md`, `skills/`, `packages/mcp/src/application/plan-edit.ts`, `packages/mcp/src/domain/render-look*.ts`.
- No golden run this phase (one golden smoke run after all motion phases). Jupitrr clip only for e2e.

## Decisions (proposed; confirm at review)

1. **Targets.** `versus`: `left` | `right`. `comparison-bars`: an item's label. `short-list`, `steps-list`: the 1-based position as text (`"1"`–`"6"`). `build-up-table`: `"<row>.<col>"`, 1-based over data cells (`"2.3"`). Unknown targets are `ACTION_TARGET_UNKNOWN` errors (switch the check on).
2. **Reveal.** When a visual has any `reveal`, items with their own `reveal` wait for it (shown as "?" where the item has a value, hidden otherwise); items without one show from the entrance. The spoken-word auto build-in of the list templates is replaced, not mixed. `reveal` with `text` sets a new shown value (the mockup's second scenario).
3. **Effects.** `focus` lights its target and dims the rest until the next `focus` or `title`. `win` / `lose` colour the target (`win` token fill; `lose` token tint plus dim) and last to the end. `pill` shows `text` in a rounded pill under the board. `title` replaces the title text and clears focus, win and lose (the next scenario).
4. **Versus gets an optional `value` per side** (`slotText(12)`, e.g. "₹18 L"), so the mockup's board is plain `versus` data.
5. **Colours.** New theme tokens `win` and `lose` in viz and render palettes (style-default win `#2FD06AFF`, lose `#FF5050FF`; light, cover and paper get readable equivalents).
6. **Long boards (#5).** Only the split limit changes (6 s → 20 s when the visual has `actions`). `FULL_SCREEN_SHARE_HIGH` stays time-based: a long full-screen board hides the face, so the guide steers long boards to `lower-plate` / `behind-speaker`.
7. **Beat snap (#32)** is the last task and may move to after Phase 6 merges (it touches render-look, which Phase 6 edits).

## Review Focus

1. A plan with no `actions` must render exactly as before on all four templates (absent snapshot + one test per template).
2. An action whose word was cut: it fires at the next kept word (`stepStartMs`); one past the last kept word never fires and must not crash or leave "?" forever without a warning (`ACTION_WORD_CUT` already warns).
3. Several actions on one word apply in listed order (title then focus ≠ focus then title).
4. "?" cells and values revealed late must keep their final width reserved, so nothing jumps when the number lands.
5. Beat snap must never move a visual or action earlier than its word start − 120 ms, and does nothing without music or with an unclear beat.

---

### Task 1: `win` / `lose` theme tokens

**Files:** Modify `packages/viz/src/domain/display-list.ts` (`ThemeToken`), `packages/render/src/ports/visual-frames.port.ts`, `packages/render/src/domain/visual-themes.ts`; tests beside each.

- [ ] Test: every palette in `visual-themes.ts` has `win` and `lose` as `#rrggbbaa`; contract colour rule accepts them.
- [ ] Add the tokens and values (Decision 5); run `pnpm vitest run --project unit packages/render/src/domain packages/viz/test/contract`.
- [ ] Commit `feat(viz,render): win and lose theme tokens`.

### Task 2: Step-effects state (`packages/viz/src/layout/step-effects.ts`)

**Interfaces — Produces:**
`boardState(actions: readonly VisualAction[] | undefined, ctx: FrameContext): BoardState` where
`BoardState = { has: boolean; title?: { text: string; progress: number }; pill?: { text: string; progress: number }; target(id: string): TargetState }` and
`TargetState = { shown: number /*0..1 reveal*/; waiting: boolean /*has a reveal not yet reached*/; text?: string; dim: number /*1 or eased to 0.35*/; tone?: { token: 'win' | 'lose'; progress: number } }`.

- [ ] Tests (pure, with `frameAt`-style motion and spoken words): no actions → `has: false`, every target `shown 1, dim 1`; reveal waits then eases over `itemInMs`; focus dims others to 0.35 and moves with the next focus; `title` clears focus/win/lose; two actions on one word apply in order; an action whose word is never shown never fires.
- [ ] Implement with `activeSteps` from `domain/steps.ts`.
- [ ] Commit `feat(viz): step-effects board state`.

### Task 3: Templates declare action targets

**Files:** `packages/viz/src/domain/template.ts` (optional `actionTargets?: (data) => readonly string[]`), `packages/viz/src/application/validate-visual.ts` (`visualStepChecks` passes them to `stepIssues`).

- [ ] Test: a template with `actionTargets` reports `ACTION_TARGET_UNKNOWN` for a wrong target, with the valid ones in the hint; templates without it skip the check (today's behaviour).
- [ ] Commit `feat(viz): templates name their action targets`.

### Task 4: `versus` builds up (#1, #2, #4)

**Files:** `templates/versus/*` — `actions: actionsSlot`, `value?: slotText(12)` per side, targets `left`/`right`.

- [ ] Tests: no actions → items equal today's (snapshot of the example); a side with a `reveal` shows "?" until its word, then its value pops in (`pop` entrance on the value only); `focus right` dims left to 0.35; `win right` fills right's value box with `win`; `pill` text appears under the cards; `title` swaps the title and a `reveal` with `text` shows the new value. Width of the value box is sized for the widest of "?", `value` and every reveal `text`.
- [ ] Commit `feat(viz): versus builds up on spoken actions`.

### Task 5: `comparison-bars` builds up (#1)

- [ ] Tests: no actions → today's; an item with a `reveal` shows its label, an empty track and "?" until its word, then the bar grows and the number counts up over `itemInMs` (never past the value); focus/win/lose/pill/title as in Task 4; targets are the labels.
- [ ] Commit `feat(viz): comparison-bars builds up on spoken actions`.

### Task 6: `short-list` and `steps-list` build up

- [ ] Tests per template: no actions → today's (including the spoken-word build-in); with reveals, each targeted item appears on its word and the newest revealed is the accent; focus dims the others; targets `"1"`…`"n"`.
- [ ] Commit `feat(viz): short-list and steps-list build up on spoken actions`.

### Task 7: New template `build-up-table` (#3)

Follow `.claude/skills/add-visual-template/SKILL.md`. Data: `title?`, `columns: slotText(14)[2–3]` (the value columns' headers; the row labels form an unnamed first column), `rows: { label: slotText(16), cells: slotText(10)[] }[2–5]` with exactly one cell per column (else a slot error naming the expected count), `actions?`. Layouts `full-screen`, `behind-speaker`, `lower-plate` (2 rows max there, else `TOO_DENSE`). A cell with a `reveal` shows "?" until its word; the cell being filled gets an accent outline and a `pop` (≤ 1.12) for `itemInMs`. Empty cell text `""` draws an empty cell. Targets `"r.c"`.

- [ ] Tests: schema caps with actionable messages (`TEXT_TOO_LONG` for long labels, wrong cell count error); `TOO_DENSE` on 1:1 lower-plate with 5 rows; reveal order; no actions = all cells shown at the entrance; contract test passes on every canvas × layout.
- [ ] Catalog import, catalog folder list, README row, `P2_PROOF_CASES` entry.
- [ ] Commit `feat(viz): build-up-table template`.

### Task 8: Long stepped splits (#5) — needs Nanak's go before editing `packages/schema`

**Files:** `packages/schema/src/domain/analysis-check-split.ts`, its test, `docs/decisions/0019-motion-schema-additions.md` (new; Phase 7 adds its layouts to it).

- [ ] Test: a split with `data.actions` (non-empty array) lasting 15 s gets no `SPLIT_TOO_LONG`; at 21 s it does, with the hint naming 20 s; a split without actions keeps the 6 s limit.
- [ ] Implement `SPLIT_STEPPED_MAX_MS = 20_000`; ADR 0019 records it (optional behaviour, no field added, old plans unchanged).
- [ ] Commit `feat(schema): stepped split boards may stay up to 20 s`.

### Task 9: Beat snap for visual starts and actions (#32)

**Files:** `packages/viz/src/domain/motion.ts` (`MotionTiming.beatsMs?: readonly number[]`, output ms), `packages/viz/src/domain/steps.ts` (`stepStartMs` snaps), render visual timing (pass beats through), `packages/render/src/application/render-job.ts` (`RenderRequest.beatsMs?`), mcp render-look (output-ms beats from `beatGrid`).

- [ ] Tests: viz — with beats, an action at 1000 ms and a beat at 1090 ms starts at 1090; a beat at 1130 ms is ignored; a beat at 890 ms is used (earlier, within 120 ms); entry window start snaps the same way; no beats → identical frames. mcp — no music or unclear beat sends no beats.
- [ ] Commit `feat(viz,render,mcp): visual entrances and actions land on the beat`.

### Task 10: Guide, skill, docs, proof, e2e

- [ ] `styles/mural/GUIDE.md` + `skills/reelsmith` (small section "Boards that build up": one board, one action per spoken value, change something every 3–5 s, long boards on lower-plate/behind-speaker). Tool description line in `plan-edit.tool.ts` for `actions`.
- [ ] `packages/viz/README.md` rows, proof SVGs at 9:16 and 16:9 for each stepped template, changeset (viz minor, render minor, mcp patch, schema patch if Task 8).
- [ ] `pnpm check`; Jupitrr e2e through MCP: a versus board with reveal/focus/win/pill/title, a build-up-table, a stepped split of ~12 s, music on; `look` at each action time; compare with the mockup cards.
- [ ] `docs/progress.md` MO-2 row in the merge change.

## Acceptance

- Existing plans render unchanged (absent snapshot green, per-template no-actions tests).
- The mockup board "1 · 2 · 4" can be written as one `versus` visual and renders: "?" → values, focus dim, winner green, pill, title change with new values.
- `build-up-table` fills its "?" cells on spoken words with an outline and pop.
- A 15 s stepped split gives no `SPLIT_TOO_LONG`; an unstepped 15 s split still does.
- With music, action and entrance times sit on a beat when one is within 120 ms.
- `pnpm check` green; e2e stills reviewed.
