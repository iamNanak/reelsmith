# Proposal: `stages` in the edit plan (documentary look)

**Status:** proposal for the lead (only a lead changes `packages/schema`). The change is made on
branch `claude/doc-stage` so the render and the director can be built and tried against it.

## Context

Documentary-style explainer reels keep the plain camera frame on screen for only a few short
gaps. Most of the time is either full-screen footage or a **stage**: the speaker cut out with the
person mask, standing on a plain white backdrop (a later review of the reference ruled out
blurred backdrops anywhere), smaller than in the camera frame and placed differently from beat to beat
(bottom centre at ~60 % of the frame width, bottom right at ~45 %), with a card, a number and the
captions in the space above.

Reelsmith already has every part but the place to say it: the person mask, the `cutout` B-roll
layout (a picture behind the speaker), the `behind-speaker` viz layout (a graphic placed clear of
the speaker) and the fit layout's blurred, darkened backdrop. None of them moves or scales the
speaker, and none is a span of words on its own, so a stage under a card cannot be written today.

## Proposed field (optional, no `.default()`, so every plan id stays the same)

```ts
// packages/schema/src/domain/stage.ts
export const StageSchema = z.strictObject({
  id: IdSchema,
  anchor: WordAnchorSchema,
  /** Absent: the engine varies it from stage to stage. */
  speaker: z
    .strictObject({
      position: z.enum(['center', 'right', 'left']),
      /** The speaker's width as a share of the frame width. */
      scale: z.number().min(0.3).max(1),
    })
    .optional(),
  /**
   * `white` (or absent): plain white. Opt-in blurs: `broll`, the nearest B-roll picture blurred
   * and darkened (else the speaker's own frame); `speaker`, the speaker's own frame blurred.
   */
  backdrop: z.enum(['white', 'broll', 'speaker']).optional(),
});

// EditPlanSchema
stages: z.array(StageSchema).max(80).optional(),
```

`idOwners` lists stage ids, so a stage id may not clash with any other id in the plan.

## Checks against the analysis (`stageIssues`, in `checkPlanAgainstAnalysis`)

| Code                | Severity | When                                                   |
| ------------------- | -------- | ------------------------------------------------------ |
| `STAGE_NO_PERSON`   | error    | the plan has stages and person masks are not `ready`   |
| `WORD_OUT_OF_RANGE` | error    | a stage's `endWord` is past the transcript             |
| `STAGE_OVERLAP`     | error    | two stages overlap in the finished reel                |
| `STAGE_WORDS_CUT`   | warning  | every word of a stage is cut, so it never shows        |
| `STAGE_UNDER_BROLL` | warning  | a B-roll item overlaps a stage and draws over it there |

## What uses it

- **render:** while a stage is on screen the footage pass draws the backdrop (white by default;
  with the opt-in `broll`, the nearest picture of `broll` or of a `photo` visual, decoded through
  the B-roll art store with the fit backdrop's blur and a 40 % darken, else the speaker's own frame
  blurred and darkened), and the speaker pass
  draws the masked speaker through a view that shrinks and places the whole frame. Behind-speaker
  and lower-plate visuals on a stage are laid out clear of the moved speaker.
- **mcp:** `plan_broll` with the new `documentary` cadence gives each beat a stage (cards above the
  speaker) or a full-screen picture, and returns the stages to add; `plan_edit` and `revise`
  accept them.

## Alternatives considered

- **A field on each visual** (`visual.stage`): a stage often has no visual (the speaker alone on
  the backdrop between two pictures), so it would need an empty visual.
- **A new B-roll layout** (`broll.layout: "stage"`): B-roll needs a picture path, and the fallback
  backdrop is the speaker's own frame; B-roll items also may not overlap visuals, which a stage
  exists to carry.

## How this fits with the other B-roll proposals

This note and `broll-split-hook-sequence.md` (the opening split, the picture sequence, the math
stage) follow the same reviewed reference rules, and land together:

- **Two kinds of white page, one rule (no blur).** The viz `math-stage` draws a whole-frame
  white page with the sum and no speaker (`packages/viz/src/domain/stage.ts`). A plan `stage`
  is the speaker cut out small on white with a card above. Both are white by default; the
  stage's blurred backdrops are opt-in only, and the math stage has none.
- **One dark caption pill on every white page.** Captions over a stage, a wide picture, the math
  stage or a picture sequence sit on a solid `#1E1D1C` pill with the yellow key word; on a stage
  they move above the shrunk speaker's head. No schema field: render finds those windows itself.
- **Cards on a stage** use the viz `paper` theme: dark ink, the key word or number on one yellow
  box, like the math stage's single yellow marker.
- **Two openings, one warning rule.** `dense` opens on the `split-top` B-roll run (with
  `extraPaths`, first change by 2 s); `documentary` opens on a split `photo` visual pinned to the
  first word, its shot changing by 2 s. Neither raises `NOT_OPENING_ON_SPEAKER`: the speaker is
  in the lower half.
- **One sharpness cap.** `BROLL_MAX_UPSCALE` (1.3x) is shared: render warns past it for B-roll,
  and `get_broll` refuses a wide documentary picture that would need more.
- **Receipts on stages.** The receipt card also takes `behind-speaker`, so a documentary stage can
  carry it; the quoted-excerpt card (`receipt-quote-text-floor.md`) is drawn and tested on full
  screen and split only so far.
