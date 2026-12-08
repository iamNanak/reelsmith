# 0010: Ideas taken from the Mirage SOP

**Status:** accepted on 2026-12-08 by Nanak (Phase 1 lead).

## Context

A friend's reel workflow (the "Mirage SOP" and its kit) showed several things our engine could
not do yet. The lead read it with Claude and listed seven ideas, plus lessons for the Mural
guide. Some ideas fit the core rule ("the agent decides, the engine draws") with small changes.
Others are large engine projects. This record says which ideas we built, how, and why we
deferred the rest.

## Decision

Built on branch `p1-mirage-ideas` (Steps 0–4):

| Step | What                                                                                                                                                         | Why this shape                                                                                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `styles/mural/GUIDE.md` lessons: short featured words, a hook cue from the first word, cuts on word edges, a check at every caption change, a pitfalls table | Docs only; the guide is already mandatory for agents (P1-H)                                                                                                                                                             |
| 1    | Stills for `look` and analyze use the clip's own colour matrix and range (`platform` `stillColour`)                                                          | An agent judging colour from a wrong-coloured still makes wrong choices. One pure helper is shared by both packages                                                                                                     |
| 2    | `captions.replace` caption dictionary: fixes a misheard name in every caption and in the featured word                                                       | The transcript stays untouched; the timeline carries the replaced text, so word indexes, anchors and slots keep working                                                                                                 |
| 3    | Camera accents `punch` and `hit` on one stressed word                                                                                                        | Designed, deterministic curves (sine lead-in, exponential decay, exactly 1 at the end) run on output time, so cuts do not make them jump. Small scale ranges per kind keep them subtle. No random shake                 |
| 4    | A share copy under 28,000,000 bytes beside any bigger reel                                                                                                   | Only the video is re-encoded, and the audio is copied so the loudness stays exact. The allowed encoders have no two-pass mode, so we measure the result and retry once. Any problem is a warning, never a failed render |

The lead re-opened Steps 5–7 on 2026-12-08:

| Step | What                                                                                                                   | Why this shape                                                                                                                                                                                                                                                                                   |
| ---- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 5    | `grade.ranges`: another look over a span of words, fading 500 ms in before the first word and out after the last       | Anchored to words like visuals, so cuts never strand a key. Each range is a graded copy overlaid only inside its frames (`enable`), with frame-exact fades; a per-frame `blend` expression was about 25× slower. New CC0 LUT `contrast`                                                          |
| 6    | Visual `layout: "split"`: the visual in the top half, the speaker's footage in the bottom half, hard cuts on its words | One schema rule (`splitRow`, `splitActiveRange`) tells viz and render the same row and frames. The speaker half is an unscaled band of footage (`Surface.drawFrameBand`, exact bytes) aimed at the median face, so it never drifts. Only 9:16 and 1:1 split; elsewhere the visual is full-screen |

Still deferred:

- **Step 7, chunk cache** (re-render only the changed seconds): it is the riskiest change.
  If one input is missing from a chunk's fingerprint, the reel shows an old frame. Do it only
  when render time blocks a real workflow, with exact frame-match tests for every edit type.

## Consequences

- Schema v1 gains only optional fields and enum values: `captions.replace`,
  `TimelineWord.joinedTo`, camera kinds `punch` and `hit`, `grade.ranges` and the visual layout `split`. An older engine cannot read a
  plan that uses them; that is the normal v1 rule.
- New plan checks: `DUPLICATE_REPLACE`, `REPLACE_NO_MATCH`, `REPLACE_OVERLAP`,
  `REPLACE_SKIPPED_OVERRIDE`, `CAMERA_SCALE_RANGE`, `CAMERA_ACCENT_RANGE`,
  `CAMERA_ACCENT_CUT`, `CAMERA_ACCENTS_CLOSE`, `CAMERA_ACCENTS_MANY`, `GRADE_RANGE_OVERLAP`,
  `GRADE_RANGE_CUT`, `GRADE_RANGES_CLOSE`, `GRADE_RANGES_MANY`, `SPLIT_TOO_SHORT`,
  `SPLIT_TOO_LONG`, `SPLIT_OVERLAP`, `CAMERA_IN_SPLIT` and `SPLIT_CANVAS`.
- New render warnings: `SHARE_COPY_TOO_LONG`, `SHARE_COPY_TOO_BIG`, `SHARE_COPY_FAILED`,
  `SPLIT_CANVAS_FALLBACK`, `SPLIT_PANEL_EMPTY` and `CUE_IN_SPLIT`.
- Not checked here: on Windows, how much Media Foundation and OpenH264 overshoot the share-copy
  bitrate (only VideoToolbox was run). The retry logic is tested with fake sizes only.
- On pure noise, VideoToolbox stays near 29 Mb/s whatever bitrate it is given, so such a reel
  gets `SHARE_COPY_TOO_BIG` and no copy. On easy footage it undershoots: a 66 s talking-head
  reel came out at 19.5 MB against a 27.5 MB target.
