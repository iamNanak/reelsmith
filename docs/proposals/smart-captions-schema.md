# Proposal: plan and report fields for smart captions

**Status:** proposal for the Phase 1 lead (only a lead changes `packages/schema`). Nothing here
is built; `packages/schema` is unchanged.

## Context

Smart captions (branch `claude/smart-captions`) are on by default inside `packages/render`, with
no plan field:

1. **Highlight picking.** Each caption page without a hand-picked emphasis gets one rule-picked
   highlight: a price, percentage, year or number first, then a proper name or acronym, then a
   contrast word; after two quiet pages, a long content word (best at a sentence end). Never a
   filler or function word. Every pick has a reason (`price`, `name`, `contrast word`, ...).
2. **Number formatting.** Spoken numbers show as numerals (`five thousand dollars` → `$5,000`,
   `fifteen lakh rupees` → `₹15,00,000`, `ten to twenty percent` → `10–20%`). Display text only;
   the words keep their timings and join one caption unit.
3. **Page breaks.** A page never crosses a hard cut, or a shot change when analyze wrote
   `shots.json`, and a page at least half full ends at a clause mark.
4. **Adaptive scrim.** A soft backing under a page only where the footage behind it is busy or
   bright for the caption's ink.

The defaults are right for most reels, but an agent cannot turn any of them off, and the render
report cannot tell the agent which words were auto-highlighted or why. Today the only way to
stop an auto pick on a page is to emphasise another word on it, and the only way to keep a
spelled-out number is a `captions.overrides` entry on its first word.

## Proposed fields (all optional, no `.default()`, so every plan id stays the same)

### `captions.auto` in the edit plan

```ts
auto: z
  .strictObject({
    /** Rule-picked highlight on pages with no hand-picked emphasis. Absent: on. */
    emphasis: z.boolean().optional(),
    /** Spoken numbers as numerals. Absent: on. */
    numbers: z.boolean().optional(),
    /** Soft backing where the footage is busy or bright. Absent: on. */
    scrim: z.boolean().optional(),
  })
  .optional(),
```

- Absent keeps today's (smart) behaviour; `false` turns one part off. Page breaks at cuts have no
  switch: a page across a hard cut is always wrong.
- Render already has the switches inside: `CaptionPassInput.scrim`, and `buildSmartPages` /
  `formatNumberWords` are single call sites, so wiring the field is a few lines.
- `edit_reel` would gain three plain-words commands ("no auto highlights", "keep numbers as
  words", "no caption backing").

### `captionPicks` in the render report

```ts
captionPicks: z
  .array(
    z.strictObject({
      word: WordIndexSchema, // the unit's first transcript word
      text: z.string(),
      reason: z.enum([
        'price', 'percentage', 'year', 'number', 'acronym', 'name',
        'contrast word', 'count', 'punchline', 'key word',
      ]),
    }),
  )
  .optional(),
```

So the agent can say "I highlighted $5,000 (a price) and Priya (a name)" and turn a pick into a
hand emphasis or drop it. `buildSmartPages` already returns these picks.

### `captionScrimPages` in the render report (optional)

A count of pages that got a scrim, so `look` and output QA can explain a darker band.
`CaptionScrims` in the caption pass keeps one entry per page, so the count is one line.

## Not proposed

- No shot list in the `Analysis` schema: render reads `shots.json` through mcp when it exists.
- No per-page or per-word scrim control: the scrim follows the footage.

## Consequences

- Old plans keep their plan ids. Their renders change (that is the point of the defaults); the
  golden before/after list is in the branch's report.
