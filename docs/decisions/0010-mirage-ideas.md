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

Deferred (not on the backlog until the lead re-opens them):

- **Step 5, grade keys** (a look that changes during the reel): each LUT is one more
  full-frame pass, and the value for talking-head reels is unproven.
- **Step 6, split-screen** (a data visual on top, the speaker below): this needs a new surface
  destination, a pass order and a check of every visual template in a half-size box. It is a
  bigger feature than the rest together.
- **Step 7, chunk cache** (re-render only the changed seconds): it is the riskiest change.
  If one input is missing from a chunk's fingerprint, the reel shows an old frame. Do it only
  when render time blocks a real workflow, with exact frame-match tests for every edit type.

## Consequences

- Schema v1 gains only optional fields and enum values: `captions.replace`,
  `TimelineWord.joinedTo` and camera kinds `punch` and `hit`. An older engine cannot read a
  plan that uses them; that is the normal v1 rule.
- New plan checks: `DUPLICATE_REPLACE`, `REPLACE_NO_MATCH`, `REPLACE_OVERLAP`,
  `REPLACE_SKIPPED_OVERRIDE`, `CAMERA_SCALE_RANGE`, `CAMERA_ACCENT_RANGE`,
  `CAMERA_ACCENT_CUT`, `CAMERA_ACCENTS_CLOSE` and `CAMERA_ACCENTS_MANY`.
- New render warnings: `SHARE_COPY_TOO_LONG`, `SHARE_COPY_TOO_BIG` and `SHARE_COPY_FAILED`.
- Not checked here: on Windows, how much Media Foundation and OpenH264 overshoot the share-copy
  bitrate (only VideoToolbox was run). The retry logic is tested with fake sizes only.
- On pure noise, VideoToolbox stays near 29 Mb/s whatever bitrate it is given, so such a reel
  gets `SHARE_COPY_TOO_BIG` and no copy. On easy footage it undershoots: a 66 s talking-head
  reel came out at 19.5 MB against a 27.5 MB target.
