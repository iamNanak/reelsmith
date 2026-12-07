# 0001: Edit plan v1

- Status: accepted
- Date: 2026-12-06
- Code: `packages/schema/src/domain/` (`edit-plan.ts`, `analysis.ts` and the files they import)
- Example: [`docs/examples/billboard-plan.json`](../examples/billboard-plan.json) with
  [`billboard-analysis.json`](../examples/billboard-analysis.json)

## Context

Reelsmith splits the work in two. The user's AI agent writes an **edit plan**: a small JSON file
that says what to keep, which words to feature and which style to use. Our engine then turns that
plan into video, the same way every time. The plan is the contract between the two halves, and
every package (analyze, render, encode, mcp, golden tests) codes against it.

A review of the first draft (plan file, Part A) found that it trusted the AI with things AI is bad
at: copying exact numbers, spelling key names right, and keeping track of which transcript it was
looking at. It also froze features nobody had built yet. Version 1 fixes that before other
packages start depending on it.

The guiding rule: **the agent only refers to things; the engine computes everything else.**

## Decision

**1. All times are source-clip time.** Every time in a plan is integer milliseconds from the start
of the raw clip. "Output time" (where a moment lands in the finished reel, after cuts) is never
written by the agent. `buildTimeline` works it out. Why: if the agent wrote output times, every
time would shift whenever a cut changed, and the agent would have to redo that arithmetic.

**2. Captions point at transcript words; they do not copy them.** The `analyze` step produces a
numbered word list with timings (`transcript.words[i]`). The plan's `captions` only says which
word indexes to emphasise, which word's text to replace (`overrides`, for spelling fixes or
Hinglish), and a dictionary of phrase fixes applied everywhere they are spoken (`replace`:
`{ from, to }`, `from` being 1–6 transcript words matched case-insensitively, ignoring edge
punctuation; the longest match wins and matches never overlap; a per-word override on any of
the words wins over the rule). A multi-word match keeps every word's timing: its first word
shows `to`, the others are marked `joinedTo` in the timeline. Timings always come from the
transcript. Why: our target is captions within 80 ms of
the spoken word. An AI that retypes hundreds of timings rounds them or invents them, and drifts
past 80 ms. A reference cannot drift.

**3. A plan is bound to one analysis.** `source.analysisId` names the analysis run whose word
indexes the plan uses. Why: re-running analysis with another speech model can split or merge
words, so "word 12" would silently point at a different word. With the id, a mismatch is caught.

**4. Strict objects, with fixable errors.** Every object rejects unknown keys. Why: with loose
objects, a typo like `caption:` instead of `captions:` "passes" and the captions just vanish.
Validators return `PlanIssue` items (`severity`, `code`, `path`, `message`, `hint`), and an unknown
key gets a "did you mean `captions`?" hint, so the agent can fix its own mistakes.

**5. Stable ids on items.** Cuts, featured words and music each carry an `id` (lowercase letters,
digits, dashes, 1–40 chars). Why: later commands like "remove cut-um" and undo need something
that does not change when the list is reordered. Indexes into arrays would.

**6. Style slots are open here, checked by the style.** `style` is `{ id, slots }`, where `slots`
is any object. Each style folder ships its own `slots.schema.json` (JSON Schema), and
`packages/render`, which owns the style registry, validates `slots` against it. Why: each
designer template needs different inputs (Billboard has `featured` words, Layercut has `cards`).
Putting every style's shape into the central schema would mean editing the contract for every
new style. See [`docs/styles/slot-contract.md`](../styles/slot-contract.md).

**7. Text and paths are cleaned.** Visible text is trimmed, must not be blank, is length-capped and
Unicode-normalised (NFC, so Devanagari typed two ways compares equal). Paths must be absolute; the
MCP layer expands `~` and relative paths before validation.

### Removed from v1

| Removed                    | Comes back with                      |
| -------------------------- | ------------------------------------ |
| `source.kind: 'script'`    | Phase 2 story mode (no footage)      |
| `visuals` (data visuals)   | Phase 2 `packages/viz`               |
| `camera` (zooms and moves) | Phase 2 face-tracked zooms           |
| Sound effects in `audio`   | Phase 2 sound library                |
| `captions.presetId`        | Not planned: the style sets the look |

Why remove them: none of these is built yet. Freezing a shape before the feature exists locks
in guesses. Adding them back later as **optional** fields is non-breaking: every v1 plan written
before still validates, because it simply does not have the new field. That is the rule for the
whole of v1: fields are only ever added as optional. `viz-spec.ts` stays in the package for
`packages/viz` to use, but it is not part of `EditPlan`.

### Checks that live outside the schema

The zod schema only checks shape. Some rules need more information and live elsewhere:

- **Plan against analysis** (`checkPlanAgainstAnalysis`, in schema, pure): the `analysisId`
  matches; times are inside the clip; caption word indexes exist; caption dictionary rules that
  match nothing, are blocked by an override or overlap another rule are warnings
  (`REPLACE_NO_MATCH`, `REPLACE_SKIPPED_OVERRIDE`, `REPLACE_OVERLAP`); a cut never splits a word
  (error); a cut edge closer than 120 ms to a kept word is a warning (target padding is
  120–200 ms); at least 1 s of footage is kept; captions on a clip with no speech is a warning.
- **Canvas support**: all five canvases are valid in the schema, but Phase 1 renders only `9:16`.
  Other canvases return an error (`CANVAS_NOT_YET`) instead of a schema change later.
- **Person mask**: a behind-the-speaker style with `masks.person` not `ready` is a warning; the
  text is drawn in front of the speaker instead.
- **Slot validation**: `packages/render` checks `style.slots` against the style's
  `slots.schema.json` and reports problems in the same `PlanIssue` shape. Because slots are
  opaque to the schema, render also checks that slot ids are unique, that slot word anchors exist,
  and that featured words were not cut (using `resolveAnchor` from schema).

## Consequences

- Good: the agent cannot break caption timing, and its mistakes come back as named, fixable
  issues rather than silent wrong output.
- Good: new styles need no contract change, only a new folder with its own slot schema.
- Cost: a plan is useless without its analysis. Tools must keep `analysis.json` next to the plan
  (the MCP work folder does this).
- Cost: slot errors are found one step later (in render, not in schema). The MCP `plan_edit` tool
  must run both checks so the agent hears about all problems at once.
- Cost: "did you mean" and the analysis checks are our own code on top of zod, so they need their
  own tests.

## Open questions (decide before Billboard ships)

- **Which text wins for a featured word?** A Billboard `featured[].text` and a caption override
  can both change how word N reads. Proposal: they are separate layers. `featured.text` changes
  only the big word behind the speaker; the override changes only the caption. Decided later
  (caption dictionary): `captions.replace` fixes apply to both the captions and the featured
  spoken text, because a misheard name is wrong everywhere; per-word overrides still change only
  the caption.
- **How long a featured word stays on screen.** The anchor says when it appears; the in, hold and
  out timing comes from the template (proposal: Lottie markers; see the slot contract).
- **Who fills colour slots** (`color:<name>` layers): the agent, or a user brand setting.
- **Other canvases.** How one template adapts from 9:16 to 16:9, 1:1, 4:5 and 4:3 (Phase 2).
