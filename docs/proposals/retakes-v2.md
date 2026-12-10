# Proposal: follow-ups to retakes v2 and the talking-head limits

Status: proposed, for the lead. The code on `claude/retakes-v2` works without any of this. Each
item below needs a change that this branch was not allowed to make (`packages/schema`, decision
0003, `docs/progress.md`).

## 1. Decision 0003: `pipelineVersion` is now 3

`analyze` now has a cut stage: best take per sentence, the hidden-restart check, cut edges set
from the voice, and pace cuts. Its suggested cuts are different from version 2's, so
`pipelineVersion` went from 2 to 3 (ids end in `-v3`) and old analyses are not reused. Decision
0003 still says "`pipelineVersion` is 2 (ids end in `-v2`)". Please change that line to 3 and
name the cut stage.

## 2. Schema: say why a cut was made

`Cut` is `{id, range, reason}`, and `Analysis` is a strict object, so the reasons go in a
sidecar, `<workDir>/<id>/cut-notes.json`. Each reason reads like "Kept the last of 2 takes (at
8.0 s): fluent" or "dropped: incomplete (6 of 13 words)". `analyze` prints them on page 1. Two
options:

- **A (smallest):** an optional `note?: string` on `Cut`. The explanation then stays with the
  cut through `plan_edit`, `revise` and the viewer.
- **B:** an optional `takes` array on `Analysis`, with the shape of the `CutNotes.takes` schema
  in `packages/analyze/src/domain/cut-notes.ts`.

Recommendation: A. The sidecar can go once A lands.

## 3. A `tighten` cut reason

Pace cuts (pauses over 0.26 s shrunk to 0.18 s) use the reason `dead-air`. A `tighten` reason
would let the viewer and `revise` treat them as optional, and leave them out of the
"removed dead air" count.

## 4. Face track: yaw, or landmarks

`FaceTrack` samples hold a box only. The look-away check estimates head turn from how much the
box narrows against its median width/height ratio. That is enough to catch a clear turn (over
about 20°), but not to tell a 12° glance from a box that jitters. A `yaw` in degrees from the
vision helper would make the 12° rule exact. So would 5-point landmarks, which BlazeFace already
gives.

## 5. Safe zones and render's caption band

The safe-zone fractions come from kajisho5/ffmpeg-skill:

| Platform | Top    | Bottom | Right |
| -------- | ------ | ------ | ----- |
| TikTok   | 12.5 % | 22 %   | 17 %  |
| Reels    | 13 %   | 22 %   | 17 %  |
| Shorts   | 15 %   | 22 %   | 15 %  |

The mural caption band's default bottom is y 1509 of 1920 (21.4 % from the bottom). It also
reaches into the like-and-share column. So `CAPTIONS_UNDER_APP_UI` fires on default plans.

Either:

- move the default band up by about 12 px and narrow it on the right; or
- make the check advisory per target platform, once plans name a platform.

Recommendation: raise the default bottom to 1497 in render. That is a one-number change with
golden-frame updates.

## 6. Cut edges whisper times block

`CUT_SPLITS_WORD` checks cuts against whisper's word times. Whisper often stretches a word over
the following silence, or lets two words touch. Two things follow:

- A voice-set edge may not move inside such a word, even where the audio is silent.
- A dropped take that touches the next word is cut midway between them. `plan_edit` then warns
  `CUT_TOO_TIGHT`.

Pace cuts are skipped wherever a stretched word covers the pause. That is why the avatar clip
got none.

Proposal: `analyze` stores voice-trimmed word ends. These are whisper's end clamped to the voice
offset, and they would feed only the cut checks, not the captions. This needs a field on
`TranscriptWord` (for example `voicedEndMs?`).

## 7. Progress

Please add a line under analyze in `docs/progress.md`. Suggested wording: "retakes v2: best take
per sentence, hidden restarts, voice-set cut edges, pace cuts; talking-head limits in plan_edit
and render QA".
