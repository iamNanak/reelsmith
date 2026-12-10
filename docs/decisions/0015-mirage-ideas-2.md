# 0015: More ideas from the Mirage SOP

**Status:** proposed on 2026-12-10 (branch `claude/mirage-2`), for the Phase 1 lead.

## Context

Decision 0010 took Steps 0–6 from a friend's reel workflow (the Mirage SOP). Its kit also has a
lessons file: review rules learned from real reviews of finished reels, plus the maker's own
checks before showing a cut. This record goes through what 0010 left: which rules became plan
checks, which became lessons for the agent, which need a plan field (proposed to the lead, not
built into the schema), and which we leave out and why.

The test for a plan check: it must be decided from the plan and the analysis alone, never block
a render, and come with a hint that names the fix. Rules that need a look at pixels or sound
stay as review lessons.

## Decision

### Ported: new `plan_edit` warnings

All are warnings in `packages/mcp`, built on `buildTimeline`, so every time is an output time,
after cuts.

| Code               | Rule taken from the SOP                                     | Fires when                                                                                                                                                  | File                      |
| ------------------ | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `HOOK_STILL`       | The hook changes shot by 2.0 s                              | The first change (jump cut, featured cue, visual in or out, camera move or accent, look change) lands after 2 s and there is no hook card                   | `pacing-issues.ts`        |
| `STATIC_STRETCH`   | Shorter distance between cuts; something new every few s    | More than 6 s of output with no change, from the first change on (up to three stretches; the hint names words inside each to land a cue on)                 | `pacing-issues.ts`        |
| `FLASH_PIECE`      | A leftover under about 0.3 s between shots reads as a flash | A kept piece of footage between cuts is shorter than 300 ms                                                                                                 | `pacing-issues.ts`        |
| `LATE_FIRST_WORD`  | Tight cuts, no dead air; start on the hook                  | The first kept word starts after 0.6 s; the hint gives the `add_cut` range                                                                                  | `pacing-issues.ts`        |
| `TRAILING_SILENCE` | End on the line that lands                                  | The reel runs more than 1.5 s past the last kept word; the hint gives the `add_cut` range                                                                   | `pacing-issues.ts`        |
| `VISUAL_TOO_SHORT` | Each image on screen long enough to read (about 0.6 s)      | A non-split visual's words last under 600 ms (split visuals keep `SPLIT_TOO_SHORT`)                                                                         | `visual-pacing-issues.ts` |
| `VISUAL_REPEAT`    | Never the same camera style twice in a row                  | Two visuals one after the other use the same template                                                                                                       | `visual-pacing-issues.ts` |
| `VISUAL_DUPLICATE` | Never reuse a shot unless the script refers back to it      | Two visuals have the same template and the same data (key order ignored)                                                                                    | `visual-pacing-issues.ts` |
| `FOOTAGE_UPSCALED` | No clip scaled up more than about 1.3×                      | Per canvas: the cover fit of the clip times the strongest camera move (an accent inside a punch-in multiplies with it) is over 1.3×; landscape-on-9:16 hint | `footage-issues.ts`       |

Examples, from the tests:

- `HOOK_STILL`: "The first visible change (a cut, big word, visual or camera move) lands at
  3.0 s; the opening reads as a still frame and viewers scroll on." Hint: "Land a change by 2 s:
  a featured cue or a punch accent on a hook word (2:shipped), a hook card, or a cut of the
  warm-up before the hook."
- `STATIC_STRETCH`: "Nothing changes on screen from 0.5–12.0 s (11.5 s)…", hint "…e.g.
  4:foldable, 8:noticed, 13:2400, 19:Samsung."
- `FOOTAGE_UPSCALED`: "On 9:16 the footage is scaled up 1.78× to fill the frame; past 1.30× it
  looks soft on a phone." For a full-HD vertical clip with a 1.2 punch-in and a 1.12 hit inside
  it: "…scaled up 1.00× to fill the frame, 1.34× at camera move "p" + "h"…".

Limits: a letterboxed clip's bars are found only at render, so `FOOTAGE_UPSCALED` measures the
whole frame and under-reports the blur-fill's picture (a lower bound). Captions are not counted
as a "change": they change on every word, and the SOP's rule is about the picture.

Caption safe zones from the SOP need no new check: render already keeps captions inside the
safe box and rejects tweaks that leave it (`CAPTION_TWEAK_INVALID`).

### Ported: lessons for the agent

- `styles/mural/GUIDE.md`: room after words that end on a stop sound (the transcript ends them
  early), start on speech and end on the last line, the pacing the checks look for, open on a
  person rather than a chart, how visuals should read (one idea, large type, one highlight, hold
  times), sharp footage, and pitfalls rows for every new code.
- `skills/reelsmith/references/visual-beats.md`: the picture proves the line it sits under, show
  the spoken verb on its word, comparisons side by side, nothing shown twice, end on a payoff the
  viewer already knows.
- `skills/reelsmith/references/qc.md`: the first 2 s move, no flash frames, listen at cuts after
  hard consonants, a clean source (no burned-in captions, watermarks or bars from an earlier
  export), clean cut edges, sharpness, facts still current.

### Proposed to the lead: `backdrop` (schema)

The SOP keeps horizontal footage horizontal, as a clean 4:3 crop the full width of a 9:16 frame
on plain white, and bans blurred fills. We now blur-fill letterboxed clips by default and crop a
plain landscape clip to fill (about 1.8× on 9:16). The proposal is one optional plan field,
`backdrop: "blur" | "white"`, absent meaning today's behaviour. The patch with its schema tests
and the wiring steps is in the lead's scratchpad as `schema-proposal.diff` (it applies cleanly
on `72b787b`).

The engine side needs no schema change and is on this branch: `FramingRequest.backdrop`
(`white`) in `packages/encode`. On white, the picture is the detected band, or the whole frame
for a landscape clip on a portrait canvas, drawn 4/3 of its fit size (a 16:9 band becomes
1080×810, centred) and padded with white: no split, no blur. It still follows the face inside
the picture. Nothing reaches it until the plan field lands.

### Deferred, and why

- **The 3D world B-roll** (scenes, hubs, camera paths, transitions through the sky, a handheld
  layer): the agent would author motion and camera paths, which our core rule forbids. Only a
  designer-made template could bring it in.
- **Split hook with video B-roll on top, speaker cut-outs over evidence, stacked before/after
  clips** (R23, R24, R27): these need video B-roll, which is B-roll Part B (decision 0014 covers
  pictures). The pacing numbers for B-roll (a cut every 0.8–1.5 s) belong there too.
- **Real social posts as on-screen receipts:** fetching and redrawing a platform's post needs
  network access and a designer card template; the user can already show their own screenshot
  as a B-roll picture (0014).
- **Smooth joins** (a 0.1 s dissolve with an equal-power audio crossfade on every jump cut):
  it changes every render, so it needs a plan switch and a measurement first. Left for the lead.
- **Safe cuts by audio** (move a cut after a stop sound until 150 ms of quiet): needs audio
  levels the analysis does not keep. A lesson for now; a candidate for `analyze`'s cut
  suggestions.
- **Burned-in text, logos and edge artefacts in the source** (captions from another app, a
  white flash or a wipe at a cut): need a look at the pixels. A `qc.md` lesson for now.
- **Facts that went stale** ("just leaked" after the launch): cannot be checked from a plan; a
  `qc.md` lesson.

## Consequences

- `plan_edit` gains nine warnings. None blocks a render. The plan-edit tool test that expected
  only `STYLE_NOT_FOUND` now checks errors only, as the featured-slot test already did, because
  the short fixture clip opens still and draws `HOOK_STILL`.
- Thresholds are constants beside each check (2 s, 6 s, 300 ms, 0.6 s, 1.5 s, 600 ms, 1.3×). They
  come from the SOP's reviews of reels at 45–60 s and may need tuning on the golden clips.
- No schema change on this branch. `backdrop` waits for the lead.
