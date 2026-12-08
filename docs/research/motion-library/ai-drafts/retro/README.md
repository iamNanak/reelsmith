# Retro (AI DRAFT — needs motion-designer review)

> **AI DRAFT — needs motion-designer review.** `template.json` was hand-written as Lottie JSON by
> an AI agent from the Retro notes in `docs/research/style-catalogue.md` (sections 1 and 2). No
> motion designer made it. Every timing, easing, colour and position is a placeholder for the
> designer to redo or approve. It is not a shipping style and is not in `styles/`.

## What it looks like

A 1980s printed-poster collage in **speaker mode**: the speaker is cut out and stands in front of
a new poster on each key phrase.

- **Sunburst poster** (`featured`): a full-frame **red `#B3261E` and cream `#EFE3C8` sunburst**
  (18 rays) centred behind the head, with a dark vignette. A **tall condensed headline** (Anton,
  upper case, 300 px, cream with a thin ink outline) sits above the head with a **deep 3D
  shadow**: 9 stepped maroon copies ending in ink. The poster punches in from 112 % while the
  rays turn 8°, and the headline drops in from above with an overshoot.
- **Stripes poster** (`stripes`): **forest green `#1E4D2B` felt with cream stripes**, a navy
  `#1F2A44` banner with cream rules holding a cream headline with a **red** 3D shadow. The
  poster slides in from the right like a quick wipe, and the banner opens vertically.
- **Stamp** (`stamp`): a **red rubber stamp** (double rounded frame, Bebas Neue word) slams down
  at the top right, tilted −8°, from 180 % to a 96 % hit and settling at 100 %.

Captions: Bebas Neue 100 px, upper case, cream `#F3E6C8`, a thick 7 px `#1A0D07` outline, the
spoken word in mustard `#F2B33D` and emphasis in `#E0442E`, bottom at y 1480.

Layer order (engine): footage → poster → stamp → speaker cut-out → captions. The groups draw in
schema order: `featured`, `stripes`, `stamp`.

## Slots

| Slot       | Text layer         | Binder          | Entries | Text limit | Fit box / floor | Placement              |
| ---------- | ------------------ | --------------- | ------- | ---------- | --------------- | ---------------------- |
| `featured` | `slot:hero`        | `anchored-text` | 1–16    | 16 chars   | 820 px / 120    | none (baseline y 600)  |
| `stripes`  | `slot:stripe-hero` | `anchored-text` | 0–16    | 16 chars   | 820 px / 110    | none (baseline y 610)  |
| `stamp`    | `slot:stamp`       | `anchored-text` | 0–6     | 12 chars   | 400 px / 77     | none (centre 680, 250) |

- `featured` is the only slot in `slots.schema.json`; all three are in `slots.schema.full.json`.
- **A new poster every 1–3 s**: alternate `featured` and `stripes` entries on consecutive
  phrases, never overlapping in time (the later group would draw over the earlier one).
- `stamp` can show over either poster.
- **No head placement on purpose.** Placement moves the whole Lottie canvas, so a placed poster
  would leave a bare strip at the top of the frame. The first draft had placement and showed
  exactly that strip in its render. The headline is therefore fixed at baseline y 600, which
  suits a mid-shot like talking-head-01, where the head overlaps its lower edge. In a tight
  close-up the head may hide most of the headline.

## Template layers

| Layer (`nm`)                            | Group        | What it is                                                                                                   |
| --------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------ |
| `slot:hero` ×10                         | `featured`   | cream face with a 5 px ink stroke, then 9 copies stepped 3 px down-right: maroon `#3A0B0B`, the last one ink |
| `sunburst` (`color:ink`, `color:paper`) | `featured`   | cream paper (1300 × 3400) under 18 red wedge rays from a repeater, centred at (540, 760)                     |
| `vignette`                              | both posters | radial gradient, clear centre to 70 % ink at the edges                                                       |
| `slot:stripe-hero` ×8                   | `stripes`    | cream face with an ink stroke, 6 red copies and one ink copy                                                 |
| `banner` (`color:banner`)               | `stripes`    | full-width navy band (y 362–662) with cream rules                                                            |
| `stripes` (`color:felt`)                | `stripes`    | forest felt with ten 70 px cream stripes (88 %) every 140 px                                                 |
| `slot:stamp`, `stamp frame`             | `stamp`      | Bebas Neue 110 px red `#B3261E`, tracking 60, in a 470 × 160 double frame                                    |
| `*-group`                               | root         | precomps that carry each group's in/out motion                                                               |

`color:` names: `color:paper`, `color:ink` (the ray colour), `color:felt`, `color:banner`.

## Markers and motion (30 fps)

| Group      | `in`           | `hold`      | `out`          | Motion                                                                                                                                             |
| ---------- | -------------- | ----------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `featured` | 0–8 (267 ms)   | 8 (frozen)  | 9–13 (133 ms)  | poster scales 112→100 % and is opaque within 2 frames; rays turn −8→0°; headline drops 260 px with an overshoot over 6 frames; fades fast in `out` |
| `stripes`  | 16–24 (267 ms) | 24 (frozen) | 25–29 (133 ms) | poster slides in 1080 px from the right; banner opens vertically over 5 frames; fades fast in `out`                                                |
| `stamp`    | 32–38 (200 ms) | 38 (frozen) | 39–44 (167 ms) | slams from 180 % to a 96 % hit at frame 4, settles at 100 %; fades in `out`                                                                        |

`out` is short on purpose. The catalogue wants a hard change of poster, and a hard cut at any
point looks fine.

## Limits

- Text stays out of the bottom 20 % and the right 12 %: headlines fit x 130–950, and the stamp
  text stays inside its frame (x ≈ 445–915 before the −8° tilt).
- Anton is condensed. "COLLABORATION" fits the 820 px box at about 142 px, and real
  16-character headlines fit at the 120 px floor. Only 16 wide letters like "W" overflow (warned
  as `CUE_TEXT_OVERFLOW`).
- **The posters need the person mask.** They are opaque and full frame. Without the mask
  (`MASK_UNAVAILABLE`) they hide the speaker completely.
- The poster stays fixed while the camera moves. A punch-in zooms the speaker but not the
  poster.
- 18 rays from a repeater give hard vector edges. The catalogue's printed look needs grain and
  print misregistration that Lottie alone cannot give.

## Missing engine features

| Look in the catalogue                                        | Drafted here as                                     | Needs                                                              |
| ------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------ |
| speaker cut out in front of each poster                      | opaque full-frame Lottie posters behind the cut-out | F9 background replacement (works today only through the mask pass) |
| print grain, moving grain, warm grade, deep blacks, glow     | nothing (flat vector colours)                       | F1 grain and glow, a warm LUT asset, F13                           |
| 16 fps film cadence                                          | nothing                                             | F1 frame-hold effect                                               |
| parallax on every layer, slow push-in, shake on impact words | static posters                                      | F8 camera kinds                                                    |
| a transition into every scene                                | in-template punch-in and slide only                 | F7 transitions                                                     |
| faceless mode (posters with no speaker), storyboard          | not drafted                                         | F6 scene inserts, P2-10 story mode                                 |
| checks, paper, felt, flip counters                           | sunburst and stripes only                           | more groups, viz counter theme                                     |
| SFX on every cut, music bed                                  | not part of a template                              | SFX exist; F11 music                                               |

## Fonts and licences

| File (`fonts/`)         | Source                                | Licence                           | SHA-256                                                            |
| ----------------------- | ------------------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| `Anton-Regular.ttf`     | render's bundled `library/anton`      | SIL OFL 1.1 (`OFL-Anton.txt`)     | `a4ba3a92350ebb031da0cb47630ac49eb265082ca1bc0450442f4a83ab947cab` |
| `BebasNeue-Regular.ttf` | render's bundled `library/bebas-neue` | SIL OFL 1.1 (`OFL-BebasNeue.txt`) | `08e4623805102d819f58601e46e345648846075e363b2ceb23313c2d1c83ec73` |

## Verification

- `pnpm style:check draft-retro` (a temporary copy in `styles/draft-retro/`, since deleted):
  every line `pass`.
- A full-slot render of talking-head-01 with `slots.schema.full.json` rendered with no issues:
  2 sunburst posters, 1 stripes poster and a stamp over it.

## Two slot schemas

- `slots.schema.json` declares only `featured`. It is what `pnpm style:check` validates, and
  it works with any plan that fills one slot. The other cue groups in `template.json` stay unused.
- `slots.schema.full.json` declares every slot the template draws. To use it, copy it over
  `slots.schema.json`. With it the plan must list every slot and pass `[]` for an unused one,
  because the `anchored-text` binder treats a missing slot as an error (`SLOT_INVALID: "<slot>"
must be a list`). A small binder change (missing slot = no cues) would let the extra slots be
  optional.

## Engine limits that apply to every AI draft

- **Everything is drawn behind the speaker.** All style cue groups are drawn in the cue pass,
  before the speaker cut-out. A graphic meant to sit in front of the speaker (a stamp on the
  chest, a pull quote over the face) needs a front-of-speaker cue pass in render.
- **`color:` names are not filled yet.** The engine passes no colours to `injectSlots`, so every
  `color:` layer keeps its designed colour. The names below are there for when it does.
- **Holds freeze.** Every `hold` marker is 0 frames long, like Mural: a looping hold would jump
  when `out` starts.
- **Placement moves the whole Lottie canvas.** A cue placed from the head (`placement`) shifts
  the full 1080 × 1920 design canvas, so a full-frame backdrop in a placed group leaves an
  uncovered strip at the top or bottom. Groups with a full-frame backdrop do not use placement.
- **One template, one probe box.** Render finds a cue's box by probing every frame of the
  whole template, so one full-frame group makes every cue of the style repaint the full frame.
  That costs render time, but the pixels are unchanged.
- The previews only checked 9:16. The other four canvases were not rendered.
