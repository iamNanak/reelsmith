# Proposal: sandwich and grid B-roll layouts

**Status:** proposal for the Phase 2 lead (only a lead changes `packages/schema`). The change is
made on branch `claude/ref-layouts` so render, mcp and the tests can build on it; it lands only
with the lead's go-ahead.

## Context

A 61 s reference reel (fast-cut explainer, 9:16) opens on a **sandwich**: a picture on the top
third, the speaker in the middle band, a second picture on the bottom third, the caption on the
lower seam. Around 26 s it bursts into a **montage grid**: 2×2, then 2 stacked, of shots that
change every 0.1–0.3 s while the speaker says a big count ("1.2 million generated images").
Neither fits a one-picture B-roll item: the sandwich needs two pictures and a speaker band in the
middle; the grid needs 4–12 shots and a swap rhythm.

## Proposed change (`packages/schema/src/domain/broll.ts`)

All new fields are optional with no `.default()`, so every existing plan id stays the same.

```ts
BROLL_LAYOUTS = [...existing, 'sandwich', 'grid'];
BROLL_COVERING_LAYOUTS = [...existing, 'sandwich', 'grid'];

/** Covering layouts that may still run in the hook time: the speaker stays in view. */
BROLL_HOOK_LAYOUTS = ['sandwich'];
brollWaitsForHook(layout) // covering and not a hook layout: render's hook rule uses it

BROLL_PICTURE_COUNTS = { sandwich: { min: 2, max: 2 }, grid: { min: 4, max: 12 } };
BROLL_GRID_SWAP_MS = 250;

// BrollItemSchema, new optional fields
extraPaths: z.array(AbsolutePathSchema).min(1).max(11).optional(),
cells: z.union([z.literal(2), z.literal(4)]).optional(),          // grid: 2×2 or 2 stacked
swapMs: z.number().int().min(150).max(350).optional(),          // grid: shot length

/** Every picture of an item: `path` under the item id, extras under `id#n`. */
brollSources(item): { key: string; path: string }[]
```

`path` stays the first picture (the sandwich's top, the grid's first shot), so every existing
consumer of `item.path` keeps working. `brollSources` is the one rule both mcp (probing, media
facts by key) and render (decoding, drawing) use for the extra pictures.

New checks in `analysis-check-broll.ts`:

- `BROLL_PICTURE_COUNT` (error): a sandwich without exactly one extra picture, a grid with fewer
  than 4 or more than 12 in all.
- `BROLL_IGNORED_FIELD` (warning): `extraPaths` on a one-picture layout; `cells` or `swapMs` on
  anything but a grid.

## Behaviour (render)

- **Sandwich**: thirds by default; the lower seam moves to the caption's middle when that sits
  55–75 % down the frame, so the caption rides the seam. The middle band is a full-width band of
  the footage, unscaled, aimed so the face sits 40 % down it (the split band's code with a
  `middle` part). It cuts in and out hard like the splits, and may share the hook time (the hook
  card draws above it). 9:16 and 1:1 only; elsewhere it is drawn as a card.
- **Grid**: cells cover the frame with black gutters; every `swapMs` all cells move to the next
  unseen shots (with exactly as many shots as cells they rotate one place), so no shot shows twice
  at once. It waits for the hook like any other cover.
- Both draw pictures only for now: a video in `extraPaths` is `BROLL_VIDEO_NOT_YET`, as for
  `path`.

## Alternatives considered

- **Two B-roll items for a sandwich** (a `split-top` and a `split-bottom` on the same words): the
  overlap check forbids it, and neither leaves a middle band for the speaker.
- **A viz template for the grid** (it would get video frames from the `video` template's clip
  reader): the brief puts the grid with the B-roll layouts, beside the user's own pictures, and
  the B-roll pass already owns the full-frame cover and the art store. Video shots in the grid
  come with B-roll video (Part B).
