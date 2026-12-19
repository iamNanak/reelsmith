# 0020: Creative quality foundation

**Status:** Accepted (2026-12-19, Nanak).

## Context

An output-quality audit on 2026-12-19 (commit `ef844eb7`) found that Reelsmith draws cleanly and
in sync, but its reels look busy and "generated". The causes sit in three layers that stack:

1. **Direction.** Hints and guides push the user's agent to react to single words on a fixed
   clock ("one cue per beat", "change every 2–3 s", "add 3–5 pictures"), while a code-only budget
   says "max 3 inserts". The agent fills a time grid with words the captions already show.
2. **Design.** Visual boards use Inter and `#FFD600`, Mural's captions use Anton and `#FFE14D`,
   and the hook uses lime. The default full-screen backdrop is 70 % black, so the speaker shows
   through as a ghost. Nothing about boards is designer-editable.
3. **Composition and motion.** The speaker jumps between full frame, split, face-circle and
   stage with hard cuts, because render keeps placement as four separate modes. Top-card and
   behind-speaker boards quietly fall back to split, and captions sit at three heights.

The review loop does not catch this: review frames cover featured-word cues only, warnings are
unranked, and there are no pixel checks.

The fix is a milestone of 25 tasks that run in parallel sessions. They touch viz, render and mcp
at the same time, so they need shared contracts that are fixed before they start. This record
is those contracts.

## Decision

We fix the audit inside the existing architecture: no rewrite, no `packages/schema` change, no
new dependency. Nine contracts (C1–C9) say where each new piece lives, who owns it and how
existing plans stay safe. A task that needs a contract changed stops and asks the lead; it never
edits the contract on its own.

**Two kinds of change, two rules** (decisions D4 and D5 in the appendix):

- **Refactors** (the theme file with today's values, the speaker shot) must give byte-identical
  frames, proven by frame hashes on the golden cases.
- **Defect fixes** (ghost scrim, black voids, captions on the face circle, a featured word drawn
  over a board, template fixes) apply to every plan, old and new. Each one is a listed, approved
  golden difference, approved only after someone has looked at before and after stills.
  `absent-snapshot.json` may be re-recorded only for the keys of the template a task fixes, with
  a key-by-key diff in the review.

**Gates.** New motion is opt-in through style slots (`style.slots.motion.layoutMorph`,
`style.slots.motion.exit`) and `visual.data.exit`. A plan without them renders as today and keeps
its planId.

## Contracts

**Constraints on every contract:**

- Plans keep using EditPlan v1, and `packages/schema` is not touched (D8, appendix).
- No new dependencies.
- No Remotion, no GSAP, no Python, no internal LLM.
- Agents never write motion code.
- Absent new keys means frames are byte-identical, except for the approved defect fixes in
  the milestone's approved-change list (see "Decision").
- planId of existing plans unchanged.

### C1 — Style theme file `styles/<id>/theme.json` (owner: CQ-20; values: CQ-21)

**Problem it solves.** Today a reel's visual boards, captions and hook each carry their own
fonts and colours, and nothing about boards is designer-editable.

**Contract.** An optional per-style file, read by render, merged into the `Theme` handed to viz:

```jsonc
{
  "version": 1,
  "fonts": {
    // optional; absent = Inter 800 / Inter 600 (today)
    "display": { "file": "fonts/Anton-Regular.ttf", "family": "Anton", "weight": 400 },
    "body": { "file": "fonts/Inter-SemiBold.ttf", "family": "Inter", "weight": 600 },
  },
  "palette": {
    // optional per token; absent token = style-default value (today)
    "accent": "#FFD600FF",
    "neutral": "…",
    "text": "…",
    "background": "#000000B3",
    "win": "…",
    "lose": "…",
  },
  "surfaces": {
    // optional; absent = today's drawing
    "fullScreen": { "kind": "scrim" }, // "scrim" (today, uses background) | "solid" | "blur"
    "plate": { "opacity": 0.88, "radiusShare": 0.5 }, // top-card / lower-plate card; radius = minTextPx × share
    "splitSeam": { "token": "accent", "px": 4 },
    "void": { "token": "background" }, // what fills uncovered canvas in face-circle / collage / bridged gaps
  },
}
```

- **Parser:** a new `packages/render/src/domain/style-theme.ts`. It is a hand-written strict
  checker, matching `caption-presets.ts` and `broll-style.ts` (not zod, same as the siblings).
  Unknown keys are an error at style load.
- **Port:** `StyleFiles.theme?` in `render/src/ports/style-source.port.ts`. The loader
  `readFiles()` in `fs-style-source.adapter.ts` reads it if present.
- **Resolution** in `visual-setup.ts themeFor()`:
  - When the plan's per-visual `theme` is `style-default` (or absent), the palette is the
    style-default palette overlaid with `theme.json.palette`, and fonts come from
    `theme.json.fonts`.
  - The named themes `light`, `cover` and `paper` keep their palettes. They take the style
    fonts only.
- **viz side:**
  - `VizTheme` gains optional `surfaces?`. `visual-frame.ts backdrop()` reads it (wired by CQ-21 in W2, not CQ-20), and when
    it is absent the code path is exactly today's.
  - `fonts` already exists on `VizTheme`.
- **Byte-identity:** CQ-20 ships `styles/mural/theme.json` with **today's values only**, or no
  file at all. Golden output and `absent-snapshot.json` must not change. CQ-21 then changes the
  values, which is an approved diff (D6).
- **Consumers affected:**
  - render `visual-setup.ts`, `render-job-parts.ts` (font families to register) and
    `fs-style-source.adapter.ts`.
  - viz `visual-frame.ts` and `theme.ts`.
  - The mcp `list_assets` style summary may mention it (CQ-91).
  - The Studio app reads styles only through mcp, so it is unaffected.

### C2 — Speaker shot (owner: CQ-50; render-internal)

**Problem it solves.** The speaker's placement is four separate modes today (`view`, `split`,
`stage`, `faceCircle` in `PassContext`), each with its own draw call, so nothing can animate
between them.

```ts
// packages/render/src/domain/speaker-shot.ts
export interface SpeakerShot {
  readonly kind: 'full' | 'band' | 'circle' | 'stage' | 'hidden';
  readonly src: Rect; // source frame pixels
  readonly dest: Rect; // canvas pixels
  readonly radiusPx: number; // 0 = square corners; dest.w/2 = circle
  readonly masked: boolean; // cut-out via person mask (stage, behind layers)
  readonly backdrop: 'footage' | 'clear' | 'white' | 'blur' | 'picture';
  readonly exactBand?: FrameBand; // present at rest for splits → keep the exact row copy
}
```

- `PassContext` gains `shot: SpeakerShot`. **The existing fields `view`, `split`, `stage`
  and `faceCircle` stay** and are derived from the same inputs during this milestone, so
  readers such as `overlay-passes.ts`, `visual-pass.ts` and `broll-pass.ts` need no change in
  CQ-50.
- `FootagePass`, `SpeakerPass` and `FaceCirclePass` draw from `shot`. At rest each kind must
  issue **exactly today's surface calls**:
  - `full`: `drawFrame` (or `drawMasked`).
  - `band`: `clear` + `drawFrameBand`.
  - `circle`: `clear` + `drawImage` with a radius.
  - `stage`: backdrop + `drawMasked`.
- The surface port is **unchanged** in CQ-50.
- **Proof:**
  - Every existing `FakeSurface.calls` test passes unchanged.
  - `default-look-identity.int.test.ts` passes.
  - Golden smoke plus the CQ-02 visual cases have **zero SSIM change** against the CQ-02
    baseline: the same frame hashes via `framemd5`.

### C3 — Layout phase timing (owner: CQ-51; viz-exported, used by render)

**Problem it solves.** If the speaker moves (render) and the board slides in (viz), they must
agree on the exact same progress every frame.

```ts
// packages/viz/src/domain/layout-phase.ts  (exported from @reelsmith/viz)
export const LAYOUT_MORPH_MS = 320; // default; from motion-library push/slide 250–350 ms
export const LAYOUT_BRIDGE_MS = 2000; // gaps shorter than this hold the shot
export function layoutPhase(
  range: TimeRange,
  atMs: number,
  morphMs: number,
): { enter: number; exit: number }; // 0..1 each, eased out-quint (0.22,1,0.36,1)
```

- The morph happens **inside** the existing active range: the first and last `morphMs`.
  Window edges and `splitActiveRange` (in schema) are therefore **unchanged**.
- **Gate:** style slot `style.slots.motion.layoutMorph: true`, added to
  `styles/mural/slots.schema.json` under `motion`. This is style data, not `packages/schema`.
  - When it is absent, render uses today's hard cut and viz uses `hardCutMotion`, so frames
    are byte-identical.
  - The planId of plans without the slot is unchanged, because the slot is simply absent.
- **viz:** `FrameContext` gains optional `layoutPhase?: {enter, exit}`. When it is present,
  split and face-circle boards slide or scale in by it instead of `hardCutMotion`
  (`motion.ts:154-169`, `hard-cut.ts`).
- **render:**
  - A shot timeline module (`render/src/domain/shot-timeline.ts`) interpolates `src`,
    `dest` and `radiusPx` between the outgoing and incoming shots using `layoutPhase`.
  - Morph frames use `drawImage` (resampled). Resting split frames keep `exactBand`, the
    pixel-exact path.
- **Bridging:** when the gate is on and the gap between two windows of the same family
  (band↔band or circle↔circle) is under `LAYOUT_BRIDGE_MS`, the shot holds through the gap.
  The uncovered area is filled with `surfaces.void` (C1). Boards exit and enter normally.
- **Transitions (cut transitions in `transition-setup.ts`):** still skipped while a band or
  circle shot is active or morphing. No change to their rule.

### C4 — Visual exits and handoff (owner: CQ-52)

**Problem it solves.** Today every visual exits with an opacity fade, and two back-to-back
boards are drawn on top of each other for about 250 ms, which ghosts two backdrops.

- **`visual.data.exit`:** an optional key split off like `data.entrance`
  (`viz/src/domain/template.ts splitEntrance`). Values: `fade` (today) | `sink` |
  `slide-down` | `slide-left` | `pop-out` | `cut`.
  - These are named presets in `viz/src/domain/exits.ts`, mirroring `entrances.ts`.
  - Exit duration is ≤ the entrance duration, between 150 and 250 ms (motion-library: exits
    150–200 ms).
  - The names are chosen to map 1:1 to future `motion.json` `phase: "out"` presets
    (general-purpose M3).
- **Style default:** `style.slots.motion.exit` uses the same enum. When it is absent, the
  exit is `fade` (today).
- **Handoff rule** (in render `visual-setup.ts withExits` and viz `motion.ts`): when the next
  visual starts within 250 ms of this one's end:
  1. The outgoing _content_ plays its exit ending at `next.start`.
  2. The incoming entrance starts at `next.start`.
  3. **The backdrop is drawn once.** If both visuals use the same backdrop kind, it stays
     opaque across the handoff and only content changes.

  This fixes V23 ghosting for **all** plans, an approved defect diff under D4.

- **Backdrop ownership:** the visual request carries an optional flag (`render/src/ports/visual-frames.port.ts`) telling viz whether to draw its own backdrop; render sets it off for the incoming visual during a same-kind handoff. Absent → today.
- **Back-to-back rule kept:** the B-roll gap of ≤ 250 ms still skips the first item's exit
  (ADR 0014).

### C5 — Caption band policy (owner: CQ-42)

**Problem it solves.** Captions currently sit at about 70 %, 62 % or 47 % depending on the
layout, and they can overlap the face circle.

1. A reel has **one caption band**, from the style (`captionBoxFor`, Mural bottomY 1468/1920).
2. Layouts make room for the band. The band does not chase layouts. In particular:
   - **Face-circle:** the circle's bottom edge sits at caption-band top − `captionGapPx`. The
     circle is centred and its diameter stays 0.38 W unless room forces it down to 0.30 W.
     Captions never lift for face-circle.
   - **Stage:** keeps today's lift. The speaker is big, so this is acceptable.
   - Full-screen B-roll on white ranges keeps the pill but **not** a mid-frame position.
3. During a morph (C3), captions switch to the target layout's band at the morph midpoint.
   They are never interpolated per frame, because that would defeat region caching.
4. `mcp/src/domain/face-circle-fallback.ts`, which copies the band to predict
   FACE_CIRCLE_FALLBACK, is updated in the same task.
5. **Boards that do not fit fall back** (added 2026-12-19, Nanak). Putting the circle above the
   band leaves a shorter board: about 482 px on 9:16 with Mural's two-line captions, against
   952 px before. A template that cannot lay out cleanly on that board, even with the circle at
   0.30 W, is drawn full-screen for that visual. Render and plan_edit warn `FACE_CIRCLE_FALLBACK`
   and name the template, so the agent can pick `split` or a simpler board. Templates are not
   redesigned to fit in this milestone.

### C6 — Agent-facing vocabulary (owner: CQ-01; used by CQ-10/11/12/13/31/34/43/60/61/62/91)

**Problem it solves.** Guidance text, hints and check codes are written by different tasks
but must use the same words.

- **Beat sheet** columns, used in `skills/reelsmith/references/visual-beats.md`: `beat`,
  `words (wA–wB)`, `claim`, `viewer question`, `job` (none | show | prove | explain |
  punctuate), `treatment`, `hero` (y/n). Most beats have job `none`. A 60 s reel has 2–4 hero
  beats.
- **Treatment ladder** (escalate only when the lower rung can't carry the beat):
  1. face
  2. caption emphasis
  3. featured word
  4. key-word card
  5. data board
  6. scene diagram
  7. photo or B-roll
  8. source card
- **Budgets:** the single source is `packages/mcp/src/domain/limit-kit.ts TALKING_HEAD_LIMITS`.
  The guide quotes the numbers, and a test (owned by CQ-10) asserts that the guide text equals
  the limit-kit values.
- **Hint line format** (CQ-11), consumed by the guide:
  - `beat N  wA–wB  S.s s  turn=<contrast|cause|list|claim|question|cta|none>  "<first 8 words…>"`
  - followed by `    candidates: <word(wI)>, …`
  - The analyze block is renamed from `featured-word candidates, one cue per beat` to
    `beats (sentence-aligned; most need no visual)`.
- **New issue codes** (each owned by one task, all `warning` severity):

  | Code                                                                        | Owner |
  | --------------------------------------------------------------------------- | ----- |
  | `PACE_CUTS_UNUSED`                                                          | CQ-11 |
  | `EMOJI_PACK_NOT_INSTALLED`                                                  | CQ-12 |
  | `SOURCE_CARD_LONG` (tier timing)                                            | CQ-30 |
  | `VERSUS_LATE_REVEAL`                                                        | CQ-31 |
  | `SCENE_MIXED_GLYPHS`                                                        | CQ-34 |
  | `CUE_IN_VISUAL`, `LAYOUT_THRASH`, `BROLL_SHORT_READ`, `BROLL_PAST_SENTENCE` | CQ-43 |
  | `LAYOUT_FALLBACK_PREDICTED`, `EMOJI_NO_ROOM_PREDICTED`                      | CQ-61 |
  | `OUTPUT_TEXT_CONTRAST`, `OUTPUT_TEXT_SMALL`, `OUTPUT_FACE_COVERED`          | CQ-62 |

- **Issue tiers** for ranking (CQ-12; codes map to tiers in one table, `issue-tiers.ts`):

  | Tier | Name             |
  | ---- | ---------------- |
  | 0    | error            |
  | 1    | budget           |
  | 2    | layout/collision |
  | 3    | timing           |
  | 4    | craft            |
  | 5    | info             |

  New codes from other tasks are added to this table by the owning task **as one line each**.
  This file is an explicit shared append-only file; each owning task adds only its own lines.

- **Concept beats input (CQ-13):** viz `findVisualMoments` takes an optional `beats` argument (sentence ranges + turn); mcp passes CQ-11's `sentenceBeats` in. Absent → today's results.

### C7 — Guide-snippet protocol (owner: CQ-01; executed by CQ-91)

- Only CQ-10 edits `styles/mural/GUIDE.md`, `skills/**` and the agent-facing tool text in W1.
- From W2 on, **no task edits them**. Each feature task ends its report with a
  `## Guide snippet` (≤ 600 bytes, plain text), plus any `list_assets`/tool-description change
  it needs.
- CQ-91 merges all snippets in W5 within the 35,000-byte GUIDE cap (D10). Tool descriptions
  are exempt: the task that owns a tool may change that tool's description.

### C8 — Visual review times (owner: CQ-60; mcp-only, no schema change)

- `reviewVisualTimes(plan, analysis, report)` lives in `mcp/src/domain/review-look.ts` or a
  sibling. For every visual, B-roll item and stage window, resolved from the plan's word
  anchors with the same `resolveAnchor` timing render uses, it returns these output times:
  1. entrance end (start + entranceMs)
  2. middle
  3. each `data.actions` time + 300 ms
  4. exit − 300 ms
- Layout fallbacks come from `report.issues` (`VISUAL_LAYOUT_FALLBACK`, `FACE_CIRCLE_FALLBACK`)
  and are listed beside the times.
- Times feed `look` (in batches of 8) and the new `look layout:"sheet"`. The sheet is a single
  composited image built from grabbed frames via encode's existing grabber, with no new
  dependency.

### C9 — Placement prediction reuse (owner: CQ-61)

- mcp predicts placement at plan_edit using the **same functions render uses**.
- render exports a pure `predictVisualPlacement(plan visual, faceTrack, canvas)` that wraps
  `speaker-setup` boxes and viz `chooseBehind`/`choosePlate`. It is added to
  `render/src/index.ts`.
- No logic is duplicated in mcp. If export is impossible without moving code across layers,
  escalate.

## Compatibility summary

| Contract                       | Saved plans                                    | New plans           | Proof                                                    |
| ------------------------------ | ---------------------------------------------- | ------------------- | -------------------------------------------------------- |
| C1 theme file (values = today) | identical                                      | identical           | golden zero diff, absent-snapshot unchanged              |
| C1 values changed (CQ-21)      | **changed (approved, D4/D6)**                  | changed             | approved golden diff list                                |
| C2 speaker shot                | identical                                      | identical           | fake-surface call logs, framemd5 equality                |
| C3 morph (gated)               | identical (no slot)                            | morph when slot set | golden zero diff without slot; new golden case with slot |
| C3 bridging                    | identical (gated)                              | gated               | same                                                     |
| C4 exit names                  | identical (absent)                             | opt-in              | absent-snapshot unchanged                                |
| C4 handoff backdrop            | **changed (approved defect)**                  | changed             | listed frames in the CQ-02 visual case                   |
| C5 caption band                | **face-circle reels change (approved defect)** | changed             | caption/circle pixel check                               |
| C6 hints/codes                 | n/a (text)                                     | new text            | updated text tests                                       |
| C8/C9                          | n/a                                            | n/a                 | unit tests                                               |

## Alternatives considered

- **Guidance text only, no check or hint changes.** Smaller, but the hints and checks would keep
  pushing quotas ("one cue per beat"), so agents would get two opposite instructions.
- **Hard-code Mural's fonts and colours in `visual-themes.ts`.** Smaller than a theme file, but
  not designer-editable, and it would be replaced by the next style.
- **Morph each pair of speaker modes separately**, with no shared shot. Rejected: six pairs of
  special code, every new layout multiplies it, and landscape or faceless layouts would redo it.
- **Crossfade the footage instead of moving it.** Rejected: it still reads as a jump, and the
  board still pops.
- **Fix the handoff only, without named exits.** This is the fallback if exits slip; exits are
  cheap once the timing code is open.
- **A blocking budget gate** (plan_edit refuses over-budget plans). Rejected (D7): it breaks
  agents that ignore warnings. The reply gets a ranked "Budget" header instead.
- **Tell agents to avoid top-card and behind-speaker.** Helps agents but leaves the engine
  falling back silently; the placement fix (CQ-40) does both.

## Consequences

- Old plans load, validate and keep their planId. They render the same, or with a listed and
  approved defect fix.
- Reels that use face-circle, full-screen boards, top-card or behind-speaker look different after
  this milestone, on purpose.
- Mural gains a designer-editable `theme.json`. Other styles can add one later; without it they
  render as today.
- The speaker's placement becomes one rectangle that can be animated. Split and face-circle may
  glide in and out when a style turns the gate on; the hard cut stays the default. This revises
  one line each in ADR 0007 and ADR 0019.
- Agent-facing text has one vocabulary (beat sheet, treatment ladder, budgets from `limit-kit`),
  and a test keeps the guide's numbers equal to the code's.
- Deferred, not part of this record: shared card components, per-template designer frames, time
  anchors, groups and rotation, z-order layers, landscape layouts, an effects registry and
  claim-matching checks.

## Appendix: decisions by Nanak (2026-12-19)

| #   | Decision                                            | Answer                                                                                                                             |
| --- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Push local `main` first and wait for CI             | Yes                                                                                                                                |
| D2  | Integration branch `int/creative-quality`           | No. Task branches merge straight into `main`; no integration branch                                                                |
| D3  | Allow a gated layout morph (revises ADR 0007, 0019) | Yes. Off for saved plans; the guide turns it on for new plans after the motion experiment passes                                   |
| D4  | Defect fixes apply to saved plans                   | Yes, each with a listed, approved golden difference. Refactors stay byte-identical                                                 |
| D5  | Scoped re-record of `absent-snapshot.json`          | Yes, only the keys of the template a task fixes                                                                                    |
| D6  | Mural token values                                  | The CQ-21 proposal (one accent `#FFE14D`, Anton display, Inter SemiBold body, opaque backdrop); Nanak sees stills before it merges |
| D7  | Budget gate                                         | Non-blocking: ranked warnings and a "Budget" header                                                                                |
| D8  | No `packages/schema` change                         | Yes                                                                                                                                |
| D9  | Deferred list (see Consequences)                    | Yes                                                                                                                                |
| D10 | Mural GUIDE cap stays 35,000 bytes                  | Yes; detail moves to `skills/reelsmith/references`                                                                                 |
| D11 | Agents may use `render_draft` and `look`            | Yes                                                                                                                                |
| D12 | Checks and golden after every wave                  | No. One full check and golden run after all waves are done; tasks run their own targeted tests and zero-diff proofs                |
| D13 | Screenshot excerpt text floor                       | 4 % for card text; 2.2 % allowed only for the quoted excerpt in a screenshot, warned below 4 %                                     |

D2 means the planning notes' "integration branch" is `main`. The contracts are unchanged by it.
