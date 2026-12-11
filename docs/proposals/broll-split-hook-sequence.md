# Proposal: the opening split and the picture sequence

**Status:** proposal for the Phase 2 lead (only a lead changes `packages/schema`). The change is
made on branch `claude/ref-layouts` so render, mcp and the tests can build on it; it lands only
with the lead's go-ahead.

## Context

A reviewed reference reel (fast-cut explainer, 9:16) set these rules for B-roll:

- **The hook is a split screen.** The most striking B-roll on the topic fills the top half, the
  speaker the bottom half, and the frame changes by 2.0 s. Never a three-band stack with the
  speaker in the middle.
- **Image runs show one picture at a time**, full width and sharp, each held long enough to read
  (0.6 s or more). No fast collage grids.
- **No picture is blown up more than about 1.3x.** Past that it looks soft.
- **No blurred backgrounds**: plain white behind pictures and sums.

An earlier draft of this proposal added a `sandwich` (picture, speaker band, picture) and a
2×2 `grid` montage. The review replaced both; neither is in the schema any more.

`split-top` already draws a picture in the top half over the speaker in the bottom half, so the
split hook reuses it. What it lacked: running in the hook's time, and changing its top picture.
A one-picture item cannot show a run, so both layouts need extra pictures.

## Proposed change (`packages/schema/src/domain/broll.ts`)

All new fields are optional with no `.default()`, so every existing plan id stays the same.

```ts
BROLL_LAYOUTS = [...existing, 'sequence'];
BROLL_COVERING_LAYOUTS = [...existing, 'sequence'];

/** Covering layouts that may run in the hook time: the speaker stays in view. */
BROLL_HOOK_LAYOUTS = ['split-top'];
brollWaitsForHook(layout) // covering and not a hook layout: render's hook rule uses it

/** Pictures in all (path + extraPaths); absent means exactly one. */
BROLL_PICTURE_COUNTS = { 'split-top': { min: 1, max: 4 }, sequence: { min: 2, max: 12 } };
BROLL_MIN_HOLD_MS = 600;            // shortest hold of one picture in a run
BROLL_SPLIT_FIRST_CHANGE_MS = 2000; // a split-top run's first change comes by then
BROLL_MAX_UPSCALE = 1.3;            // the most a picture is blown up

BrollItem += {
  extraPaths?: AbsolutePath[1..11]; // split-top: the next top pictures; sequence: the rest
  holdMs?: int 600..5000;           // each picture's hold; absent: an even share of the window
};

brollSources(item) // [{ key: id, path }, { key: `${id}#1`, path: extraPaths[0] }, ...]
```

`brollSources` names the media-fact and decoded-art key of every picture, so mcp (which probes
the files) and render (which decodes them) agree without a second map.

### Plan checks (`analysis-check-broll.ts`)

- `BROLL_PICTURE_COUNT` (error, at `broll[i].extraPaths`): a sequence with one picture, or a
  split-top with more than four.
- `BROLL_RUN_TOO_SHORT` (warning): the window cannot give every picture 600 ms; the last ones
  would never show.
- `BROLL_IGNORED_FIELD` (warning): extraPaths on another layout, or holdMs on a one-picture item.

### Render behaviour

- **Opening split:** `split-top` no longer waits for the hook card. With extraPaths its top
  picture changes in turn; the first hold is cut to 2 s, the rest share the window. The bottom
  half is the existing face-aimed band of the camera frame.
- **Sequence:** a white page over the whole frame; each picture as wide as the frame (above the
  captions when they sit low), letterbox and pillarbox bars trimmed off, never scaled past 1.3x
  (a small picture sits centred on white instead), placed a little above the middle.
- **Sharpness:** a new `BROLL_UPSCALED` warning when a full, fit, card, overlay or split picture
  is blown up past 1.3x (`BROLL_LOW_RES` still covers past 2x).
- A video in extraPaths is `BROLL_VIDEO_NOT_YET`, like `path`.

### The math stage (viz, no schema change)

`math-stage` on `full-screen` draws on a plain white page in dark ink, large type, one idea a
line, and one yellow marker behind the result. The page lives in `packages/viz/src/domain/stage.ts`
alone, so a designed stage can replace it.

## Alternatives considered

- **A separate `split-hook` layout.** Rejected: it would draw exactly what `split-top` draws.
- **A list of items, one per picture.** Rejected: the hold rhythm and the 2 s first change belong
  to the run, and back-to-back items each get their own entry transition and sound.
- **Scaling the decoded picture up in the decoder.** Rejected: the cap is a draw rule; the
  decoder never scales up.

## Not covered yet

(How this sits with the documentary `stages` and the dark caption pill: `stages-schema.md`.)

- The bottom half of the opening split is the camera frame, not the person cutout on white (a
  plan `stage` from `stages-schema.md` can do that over a split's words later).
- Video shots in a run (B-roll video is not drawn yet).
- The director opens on the split only on the `dense` cadence; `reel` and `calm` offer it as an
  alternative.
