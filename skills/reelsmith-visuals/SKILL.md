---
name: reelsmith-visuals
description: Choose and place data visuals (counters, charts, comparisons, timelines, maps) in a Reelsmith reel. Use when a script has numbers, steps, dates, rankings or before-and-after changes, or when the user asks what to show on screen.
---

# reelsmith-visuals

Part of the `reelsmith` skill (step 6, beat map). Read `reelsmith/references/visual-beats.md` first.

## Finding the moments

Run `find_visual_moments` after `analyze` or `story`. It finds steps, years, before-and-after
changes, comparisons, percentages and places in the transcript. Use a suggestion only when:

- the numbers are spoken in the clip (the visual takes them from the words, never from you), and
- it shows something the face can't: a scale, a change, an order.

Two or three strong visuals beat six weak ones.

## Turning an abstract idea into a picture

Pick the closest template `list_assets` offers; if none fits, keep the face and a featured word.

| Idea in the script      | What tends to read                                       |
| ----------------------- | -------------------------------------------------------- |
| "From X to Y", growth   | A before-and-after or a counter rising to the new number |
| "Better than", rankings | A ranked comparison with the winner last                 |
| A price or a cost       | A counter in the creator's currency                      |
| Steps, a process        | Numbered steps, one per beat                             |
| A date, history         | A timeline with "now" marked                             |
| Where something happens | A map with the place lit                                 |
| "Tiny next to huge"     | A size comparison                                        |
| "Works with everything" | A row of plain shapes lighting one by one, never logos   |

## Boards that build up

A comparison, ranking or table can fill in as it is spoken instead of showing everything at once.
Add `data.actions` to the visual (`versus`, `comparison-bars`, `short-list`, `steps-list` and
`build-up-table` take them): one action per spoken value, firing on `atWord`, in word order, at
most 12. The full rules (what each `do` does, targets, timing) are in the style guide, section
"Boards that build up".

```json
{
  "template": "versus",
  "anchor": { "startWord": 0, "endWord": 19 },
  "layout": "full-screen",
  "data": {
    "title": "Rent or buy? (5 years)",
    "left": { "label": "Rent", "value": "₹18 L" },
    "right": { "label": "Buy", "value": "₹25 L" },
    "actions": [
      { "atWord": 8, "do": "reveal", "target": "left" },
      { "atWord": 12, "do": "reveal", "target": "right" },
      { "atWord": 17, "do": "win", "target": "left" },
      { "atWord": 19, "do": "pill", "text": "Renting cheaper by ₹7 L" }
    ]
  }
}
```

`atWord` is the word's index in the transcript; the values come from what the speaker says.

## Pictures on a word: glyphs

`key-word` takes an optional `glyph`, drawn above the word in the accent colour (dark text on a white stage). Use one when the
word names a thing a small picture makes instant (money, a rocket, a warning), not on every beat.

- `"icon:<lucide-name>"`: never guess the name. Call `find_icon` with plain words (English or
  common Hinglish like `paisa`); it returns up to 6 `icon:<name>` with tags and up to 3
  `emoji:<char>`. An unknown icon is an error that lists the 3 closest names.
- `"emoji:<emoji>"` (or hex, `emoji:1f525`): only the 124 emoji in the emoji pack. Install it
  first with `install_assets { "ids": ["emoji:noto"] }`; a missing file at render is a warning
  with that hint.

## Entrances

Every visual takes an optional `data.entrance`: `fade`, `rise`, `pop`, `bounce`, `slide-up`,
`slide-left`, `draw-on`, `count-up`, `type`. Leave it out and the style's motion family
(`style.slots.motion.family`) applies, else a gentle rise. An unknown name is `SLOT_INVALID` at
`data.entrance`.

- `pop`: a small thing that should feel punchy (a key word, a badge). `bounce`: playful only.
- `slide-up`: a calm board or card that arrives with the line. `slide-left`: a next item or step.
- `draw-on`: lines and paths (line charts, timelines, routes). `count-up`: a number that rises.
- `type`: words that should appear as if typed (a quote, a search).
- Overshoot exists only in `pop` and `bounce`; use one entrance style for the whole reel and
  change it only when a beat calls for it.
- Never on `layout: "split"`: a split always cuts in hard, and the plan warns
  `ENTRANCE_ON_SPLIT`.
