# Motion upgrade Phase 1: checks and agent guidance — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `plan_edit` and the render's output check warn about the retention, loop, cover, beat and
colour problems the 10-Short study found, the engine stops short visuals exiting slower than they
enter, and the guide and skill teach agents the motion rules.

**Architecture:** New warnings are pure `xIssues(...)` functions in `packages/mcp/src/domain/`, wired
through one new application file (`craft-checks.ts`) so `plan-edit.ts` stays under 300 lines. One
check needs the drawn visual (app UI), so it lives in viz's `validateVisual`; one needs pixels (loop),
so it runs in the render worker's output QA. Guidance is text in `styles/mural/GUIDE.md` and
`skills/`.

**Tech stack:** TypeScript strict, vitest, zod (read only), existing ports. No new dependency.

**Spec:** `~/reelsmith-paused/plans/motion-master-plan.md`, section "Phase 1" and "Safety rules".
Phase 0 facts: `~/reelsmith-paused/MOTION-HANDOFF.md`.

## Global Constraints

- Warnings never block a render: every new code has `severity: 'warning'`.
- Absent = today: a plan that triggers none of the new checks gets exactly today's issue list,
  except `STATIC_STRETCH`, whose threshold moves 6000 → 5000 ms (intended, spec).
- `packages/viz/test/proof/absent-snapshot.json` is never regenerated and must still pass.
- No edit to `packages/schema` (lead only; nothing in Phase 1 needs it).
- Functions ≤ 40 lines, files ≤ 300 lines, domain pure (no I/O), named exports, ports and adapters.
- Test only with `~/Movies/Reelsmith/test-media/jupitrr-person.mp4`; never talking-head-01.
- Run golden only after telling session `reelsmith-b9` (Phase 4 runs in parallel), and tell it when done.
- Phase 4 adds `...countdownIssues(...)` beside `...visualStepIssues(...)` in `plan-edit.ts`'s
  `engineIssues`; do not move or rename that list.
- ExpoCut's numbers (skin 8 %, LUT 0.6) are unsourced: keep them in one constants file with a comment
  saying so.

## Rulings made while planning (from the code, 2026-12-17)

| Master-plan item                                              | Ruling                                                                                  | Why                                                                                                                                                                                          |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #16 count emoji pops, building-block pieces, preset switches  | Not counted now                                                                         | None exists yet (no schema field; `captions.preset` is one per reel). Phases 3/6 add each to `changeTimes` when they add it. B-roll windows, which do exist and are missed today, are added. |
| #20 `MOTION_FAMILY_MIXED`                                     | Moved to Phase 3                                                                        | No template accepts a per-piece `entrance` until Phase 3, so the check could never fire.                                                                                                     |
| #20 `EXIT_LONGER_THAN_ENTRANCE`                               | Engine fix instead of a warning (Task 1)                                                | The agent cannot change exit length; the engine owns it. Clamping the exit is the real fix.                                                                                                  |
| #33 auto-colour saturation cap 1.15 with a face               | No change                                                                               | `auto-colour.ts` already caps saturation at `SAT_MAX = 1.12` for every clip.                                                                                                                 |
| #31 3–5 word cover text vs the hook slot's "8 words or fewer" | Warn above 5 words; reword the slot description to "3–5 words where you can, 8 at most" | One rule for agents, not two.                                                                                                                                                                |
| #34 README `npx skills add` line                              | Not added                                                                               | Unverified third-party installer; README keeps the copy/link instruction for every folder.                                                                                                   |

## Review Focus

1. A reel with no music, or with music whose beat is unclear: `CUT_OFF_BEAT` must stay silent (Task 5 test).
2. A clip where the face is never seen (no face track file, or every sample has no box): `GRADE_STRONG_ON_SKIN` silent (Task 6 test).
3. A reel that fades to black at the end, or starts on black: `LOOP_MISMATCH` silent (Task 4 test).
4. Hook position `auto` (resolved only at render): `COVER_OUTSIDE_CROP` silent; only named positions are checked (Task 3 test).
5. A plan with no 9:16 canvas (16:9 only): `VISUAL_UNDER_APP_UI` and the cover checks silent (Tasks 3, 7 tests).

---

### Task 1: Exit never longer than the entrance (viz)

**Files:**

- Modify: `packages/viz/src/application/visual-frame.ts` (entrance path, ~lines 100–150), `packages/viz/src/domain/motion.ts` if the exit length is read there
- Test: `packages/viz/src/application/visual-frame.test.ts`

**Interfaces:**

- Consumes: `entranceMs(name, durationMs)` (`domain/entrances.ts:49`), `EXIT_MS` (360), `entranceFor(...)`.
- Produces: no new export. Behaviour: when an entrance applies (family set or `data.entrance`), the fade-out lasts `min(row.outMs, entranceMs(entrance, visualMs))`.

- [ ] **Step 1: Failing test** `'a family visual shorter than 900 ms fades out no slower than it entered'`: family `pop`, visual window 700 ms (stat-counter proof case words trimmed to 700 ms). Assert opacity is 1 at `endMs + HOLD_MS - entranceMs('pop', visualMs) - 1` and 0 at the fade end; i.e. the fade spans ≤ `entranceMs('pop', 700)` (= 280 ms).
- [ ] **Step 2:** Run `pnpm --filter @reelsmith/viz test visual-frame` — FAIL (fade spans 360 ms).
- [ ] **Step 3:** Clamp the exit only on the entrance path; the no-entrance path is untouched.
- [ ] **Step 4:** Run viz tests incl. `test/proof` — all pass, `absent-snapshot` 132/132 unchanged.
- [ ] **Step 5:** Commit `fix(viz): a visual with an entrance never exits slower than it entered`.

### Task 2: Retention — still stretches, B-roll changes, opening hook (mcp)

**Files:**

- Create: `packages/mcp/src/application/craft-checks.ts` (move `allCraftIssues` here from `plan-edit.ts`; it gains a `tracks` input in Task 5 and `faceTrack` in Task 6)
- Create: `packages/mcp/src/domain/opening-issues.ts` + `opening-issues.test.ts`
- Modify: `packages/mcp/src/domain/pacing-issues.ts` (`STILL_MAX_MS`, `changeTimes`), `pacing-issues.test.ts`, `packages/mcp/src/application/plan-edit.ts` (import only)

**Interfaces:**

- Produces: `allCraftIssues(input: CraftCheckInput): PlanIssue[]` with `CraftCheckInput { plan; analysis; featuredSlot: boolean; brandTerms: readonly string[] }` (later tasks add optional fields).
- Produces: `export function changeTimes(plan: EditPlan, timeline: Timeline): number[]` (now exported from `pacing-issues.ts` for `opening-issues.ts`).
- Produces: `openingIssues(facts: PacingFacts): PlanIssue[]` emitting `NO_HOOK`.

- [ ] **Step 1: Move** `allCraftIssues` to `craft-checks.ts` unchanged; `pnpm --filter @reelsmith/mcp test plan-edit` passes (pure move).
- [ ] **Step 2: Failing tests** in `pacing-issues.test.ts`:
  - `'a 5.5 s still stretch is reported'` → one `STATIC_STRETCH` (was silent at 6000).
  - `'a 4.9 s still stretch is not'` → none.
  - `'a B-roll picture coming and going counts as a change'` → a 9 s stretch split by a B-roll item at 4–6 s gives no `STATIC_STRETCH`.
- [ ] **Step 3:** `STILL_MAX_MS = 5000`; `changeTimes` adds each `plan.broll[]` anchor's resolved start and end. Keep the message text; only the number changes.
- [ ] **Step 4: Failing tests** in `opening-issues.test.ts`, codes and path `style.slots.hook`:
  - `'NO_HOOK when nothing but speech happens in the first second'` (first change at 1500 ms, no hook card) → one `NO_HOOK`.
  - `'silent when a hook card is set'`, `'silent when a visual or featured cue starts by 1000 ms'`.
  - `'silent when HOOK_STILL already fires'` (first change after 2000 ms → only `HOOK_STILL`, from `pacingIssues`).
  - `'a jump cut alone is not a hook'` (only change in first second is a segment boundary) → `NO_HOOK`.
  - `'reel shorter than 5 s: silent'`.
- [ ] **Step 5:** Implement. Hook moments = hook card set, or any of: featured cue start, visual start, B-roll start, camera move start, grade range start, at ≤ 1000 ms output. Message: `Nothing grabs attention in the first second: no hook card, big word, visual or camera move before 1.0 s.` Hint: `Add a hook card (style.slots.hook), a featured cue on a word in the first second, or start on a visual.` Wire into `allCraftIssues`.
- [ ] **Step 6:** Run mcp tests; commit `feat(mcp): retention checks — 5 s still stretches, B-roll counts as change, NO_HOOK`.

### Task 3: Hook card as the cover (mcp + mural)

**Files:**

- Create: `packages/mcp/src/domain/cover-issues.ts` + test
- Modify: `packages/mcp/src/application/craft-checks.ts`, `styles/mural/slots.schema.json` (hook `text` description wording only), `packages/mcp/src/adapters/tools/look.tool.ts` (description sentence)

**Interfaces:**

- Consumes: `HookPresetInfo` from `ports/catalog.port.ts:47` (must expose `positions` and `lineStepPx`; if it does not, add both to the port and its adapter).
- Produces: `coverIssues(input: { plan: EditPlan; hookPresets: readonly HookPresetInfo[]; defaultPreset?: string }): PlanIssue[]` emitting `COVER_TEXT_WORDS`, `COVER_OUTSIDE_CROP`.

- [ ] **Step 1: Failing tests:**
  - `'COVER_TEXT_WORDS for 7 words'`, `'silent for 4 words'`, `'silent for 2 words'` (only > 5 warns; words split on whitespace, `\n` counts as a space).
  - `'COVER_OUTSIDE_CROP for position top on 9:16'` (y 330 < crop top 420).
  - `'silent for position upper'` (520), `'silent for auto or no position'`, `'silent when the plan has no 9:16 canvas'`, `'silent with no hook card'`.
  - `'3 forced lines at middle'`: y 860 + 3 × 132 = 1256 ≤ 1500 → silent.
- [ ] **Step 2:** Implement. The 1:1 crop of 1080×1920 is y 420–1500. Block = `[position, position + lines × lineStepPx]`, lines = forced `\n` count + 1. Paths: `style.slots.hook.text`, `style.slots.hook.position`. Hints name the preset's in-crop positions.
- [ ] **Step 3:** Hook slot `text` description: replace "8 words or fewer where you can" with "3–5 words where you can, 8 at most; it is also the reel's cover". `look` description: add "Pass atMs [0] to see the cover frame; the default frames skip it."
- [ ] **Step 4:** `pnpm style:check mural`, mcp tests pass; commit `feat(mcp): cover checks for the hook card`.

### Task 4: Loop check — plan and rendered output

**Files:**

- Create: `packages/mcp/src/domain/loop-issues.ts` + test (plan side, pure)
- Create: `packages/mcp/src/domain/loop-frames.ts` + test (pixel compare, pure)
- Modify: `packages/mcp/src/application/render-worker.ts` (`outputQa`), its deps type and `src/container.ts` (give it `FramePixels`)

**Interfaces:**

- Consumes: `FramePixels.read({ path, atMs, width })` (`ports/broll-research.port.ts:20`), `meanDiff` from `domain/broll-qc-pixels.ts`.
- Produces: `loopIssues(facts: PacingFacts): PlanIssue[]` (`LOOP_BREAKER`); `loopMismatch(first: PixelFrame, last: PixelFrame): PlanIssue | undefined` (`LOOP_MISMATCH`).

- [ ] **Step 1: Failing tests** (`loop-issues.test.ts`), reels < 15 s only:
  - `'LOOP_BREAKER when the last kept words are "follow for more"'`; also "like and subscribe", "link in bio", "comment below", "follow karo" (case-insensitive, last 6 kept words).
  - `'LOOP_BREAKER when a visual or hook card is on screen in the last 1000 ms'`.
  - `'silent for a 15 s reel'`, `'silent when the reel ends on plain speech'`.
- [ ] **Step 2:** Implement; path `cuts`; hint: end on the last spoken line so the reel loops into its opening.
- [ ] **Step 3: Failing tests** (`loop-frames.test.ts`) with synthetic 32×32 frames:
  - identical frames → undefined; very different frames → `LOOP_MISMATCH`.
  - `'either frame near black (mean luma < 0.05) → undefined'` (fades to or from black).
- [ ] **Step 4:** Implement with `LOOP_DIFF_MAX` in `loop-frames.ts`. Calibrate it in Task 8 on the Jupitrr render (first vs last frame of a normal cut reel must pass; first vs a mid-reel B-roll frame must fail) and record the value and the two measured diffs in the constant's comment.
- [ ] **Step 5:** `outputQa` reads frames at 0 and `durationMs − 1` frame for reels < 15 s, width 64, and adds the issue with the existing "Output QA: " prefix. A read error adds nothing (never fails the job).
- [ ] **Step 6:** Render-worker test with a fake `FramePixels`; mcp tests pass; commit `feat(mcp): loop checks for short reels`.

### Task 5: Cuts off the beat (mcp)

**Files:**

- Create: `packages/mcp/src/domain/beat-issues.ts` + test
- Modify: `packages/mcp/src/application/craft-checks.ts` (`tracks` input), `plan-edit.ts` (`engineIssues` already loads `tracks`; pass them)

**Interfaces:**

- Consumes: `beatGrid(plan, timeline, tracks)` and `BEAT_WINDOW_MS` (120) from `domain/auto-motion-beats.ts`; `toOutputMs`.
- Produces: `beatIssues(input: { plan: EditPlan; analysis: Analysis; tracks: readonly BeatTrack[] }): PlanIssue[]` emitting `CUT_OFF_BEAT`.

- [ ] **Step 1: Failing tests:**
  - 120 bpm track, a cut 200 ms from the nearest beat → one `CUT_OFF_BEAT` whose hint names the beat's output time in seconds (one decimal).
  - cut 100 ms from a beat → silent.
  - `'no music'`, `'unclear beat'` (`beatStrength` below the clear threshold), `'plan with no cuts'` → silent.
  - 6 off-beat cuts → one issue listing the first 3 cut times (never one issue per cut).
- [ ] **Step 2:** Implement. Cut moments = each segment's `outputStartMs` after the first; beats mapped to output ms. Path `cuts`. Never suggest moving a cut that would clip a word: the hint says "if the words allow".
- [ ] **Step 3:** mcp tests pass; commit `feat(mcp): CUT_OFF_BEAT warning`.

### Task 6: Strong grade on skin (mcp)

**Files:**

- Create: `packages/mcp/src/domain/colour-limits.ts` (constants, comment: "ExpoCut values, unsourced; checked on the Jupitrr clip in Task 8"), `packages/mcp/src/domain/grade-skin-issues.ts` + test
- Modify: `packages/mcp/src/application/craft-checks.ts` (`faceTrack` input), `plan-edit.ts` (load it once with `deps.work.loadFaceTrack(analysis.id)`; `talkingHeadCheck` keeps its own load)

**Interfaces:**

- Consumes: `FaceTrack` (`packages/schema/src/domain/face-track.ts`, boxes are 0–1 fractions, `atMs` source time), `resolveAnchor`, `toSourceMs`.
- Produces: `gradeSkinIssues(input: { plan; analysis; faceTrack: FaceTrack | undefined }): PlanIssue[]` emitting `GRADE_STRONG_ON_SKIN`; constants `SKIN_FACE_SHARE = 0.08`, `STRONG_LUT = 0.6`.

- [ ] **Step 1: Failing tests:**
  - base grade `{lutId: 'teal-orange', strength: 0.9}`, face box 0.3 × 0.4 in every sample → one issue, path `grade.strength`.
  - strength 0.5 → silent; `lutId: 'neutral'` → silent; face box 0.2 × 0.3 (6 %) → silent.
  - a grade range at strength 0.9 over words where the face is big → issue with path `grade.ranges.<k>.strength`.
  - `faceTrack` undefined, or no sample has a box → silent.
- [ ] **Step 2:** Implement: the face counts as big when the median box area over the graded span (samples inside it) exceeds `SKIN_FACE_SHARE`. Hint: lower strength to 0.6 or less, or use the LUT only on B-roll.
- [ ] **Step 3:** mcp tests pass; commit `feat(mcp): GRADE_STRONG_ON_SKIN warning`.

### Task 7: Visuals under the app's UI (viz + mcp)

**Files:**

- Modify: `packages/viz/src/application/validate-visual.ts` (+ test), the frame-check type it takes, `packages/mcp/src/ports/catalog.port.ts` (`VisualFrameCheck.appUi?`), `packages/mcp/src/application/plan-edit.ts` (`framesFrom` adds `appUi` on 9:16), the render/viz adapter that forwards the frame check
- Modify: `packages/mcp/src/domain/safe-zones.ts` (export `appUiMargins(): { top: number; right: number }` = max over `PLATFORM_ZONES`, i.e. top 0.15, right 0.17)

**Interfaces:**

- Produces: frame check field `appUi?: { top: number; right: number }` (fractions); viz warning `VISUAL_UNDER_APP_UI`, path `visuals.<k>.layout`.

- [ ] **Step 1: Failing viz tests:** a settled stat-counter whose content box starts above 0.15 × height on 9:16 with `appUi` given → warning; same without `appUi` → silent; full-bleed backdrop and full-bleed media ignored (only content items count); content right edge past 0.83 × width → warning.
- [ ] **Step 2:** Implement on the settled frame validateVisual already draws (no entrance transform). Message names the app UI part covered (top bar, like and share column). Hint: use `lower-plate` or a layout lower in the frame.
- [ ] **Step 3: Failing mcp test** in `test/tools/plan-edit.test.ts`: a 9:16 plan with a full-screen visual reaching the top bar gets `VISUAL_UNDER_APP_UI`; the same plan on 16:9 only does not.
- [ ] **Step 4:** Wire; viz + mcp tests pass, `absent-snapshot` unchanged; commit `feat(viz,mcp): VISUAL_UNDER_APP_UI`.

### Task 8: Guide, skills and end-to-end check

**Files:**

- Modify: `styles/mural/GUIDE.md`, `skills/reelsmith/SKILL.md`, `README.md` (skills section), `packages/mcp/test/tools/style-guide.test.ts`
- Create: `skills/reelsmith-captions/SKILL.md`, `skills/reelsmith-visuals/SKILL.md`, `skills/reelsmith-broll/SKILL.md`, `skills/reelsmith-story/SKILL.md`
- Create: changesets for `@reelsmith/mcp` and `@reelsmith/viz`

- [ ] **Step 1: GUIDE.md**, new `### Motion and retention` under section 3, at most ~1.5 KB: two reel formats (talking head with boards; story with visuals), small captions over big ones when a board is up, something changes every 3–5 s, one motion family per reel (`style.slots.motion.family`), hook card doubles as the cover (3–5 words, in the 1:1 crop), end on the last spoken line so the reel loops. Do not document `data.actions` or `data.entrance` (they arrive in Phases 2–3). Add every new code to the pitfalls table (section 8). Trim duplicated text so the file stays ≤ 32 000 bytes.
- [ ] **Step 2:** Test in `style-guide.test.ts`: `'the Mural guide stays under 32 000 bytes'`.
- [ ] **Step 3: Skills.** `skills/reelsmith/SKILL.md` becomes the router: the flow (analyze → plan → plan_edit → render → look) and when to read each sub-skill. Each sub-skill is a folder with `SKILL.md` (frontmatter `name`, `description` only), moving the matching text out of the router and `references/` (no text duplicated). README lists the five folders with the existing copy/link instruction.
- [ ] **Step 4: Full check:** `pnpm check`; tell `reelsmith-b9`, then `REELSMITH_MODELS_DIR=$PWD/models pnpm golden:run --set smoke`; expected: only the 4 failures known on main (fillers-pauses-02, hinglish-hindi-01 and talking-head-01 billboard-fixture, talking-head-01.mural.broll) with their known scores; tell `reelsmith-b9` when done; `pnpm build` again after it.
- [ ] **Step 5: End-to-end** on the Jupitrr clip through a fresh MCP server: one plan built to trigger each new warning (hook position `top`, 7-word hook, LUT 0.9, music with off-beat cuts, < 15 s ending "follow for more", full-screen visual near the top) and one clean plan with none. Render the clean plan; calibrate `LOOP_DIFF_MAX` (Task 4 Step 4); check `look` at `atMs [0]`. Clean renders and golden output afterwards.
- [ ] **Step 6:** Changesets; commit `docs: motion and retention guidance; split reelsmith skill`.
