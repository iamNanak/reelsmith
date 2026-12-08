# Spiral (AI DRAFT — needs motion-designer review)

> **AI DRAFT — needs motion-designer review.** `template.json` was hand-written as Lottie JSON by
> an AI agent from the Spiral notes in `docs/research/style-catalogue.md` (sections 1 and 2). No
> motion designer made it. Every timing, easing, colour and position is a placeholder for the
> designer to redo or approve. It is not a shipping style and is not in `styles/`.

## What it looks like

A glossy **violet glass ribbon** sweeps diagonally behind the speaker, from lower left to upper
right, drawn on with a trim path. It has a gradient body, a white gloss line, a thin echo ribbon
and a soft glow. Three small glass orbs pop around it. A soft deep-violet haze sits behind the
word area so white type reads on bright walls. On each key phrase one **white italic serif
word** (Instrument Serif Italic, 230 px) lands behind the head with a violet glow.

Two optional extras:

- a **cream card** behind the head with an italic title and two rows whose violet checks tick on;
- a **frosted glass tile** at the top with a violet icon and one key word.

Captions: Inter SemiBold 84 px, white, lower case, with a `#C9B6FF` lilac highlight on the
spoken word and a 5 px `#1B1530` stroke, bottom at y 1480.

Layer order (engine): footage → these cues → speaker cut-out → captions.

## Slots

| Slot       | Text layer        | Binder          | Entries | Text limit | Fit box / floor          | Placement            |
| ---------- | ----------------- | --------------- | ------- | ---------- | ------------------------ | -------------------- |
| `featured` | `slot:hero`       | `anchored-text` | 1–12    | 16 chars   | 820 px (x 130–950) / 115 | head, `overlapPx` 40 |
| `card`     | `slot:card-title` | `anchored-text` | 0–4     | 20 chars   | 600 px / 77              | none (fixed)         |
| `tile`     | `slot:tile`       | `anchored-text` | 0–8     | 10 chars   | 520 px / 77              | none (fixed)         |

- `featured` is the only slot in `slots.schema.json`; all three are in `slots.schema.full.json`.
- `card` and `featured` use the same space above the head, so the agent must not anchor them to
  overlapping words (the schema descriptions say so). `tile` sits above the card and can show
  with it.
- The card rows are decoration only: two lilac pills with grey skeleton bars. Real row text that
  lights up as it is said needs the list binder (F3).

## Template layers

| Layer (`nm`)                                           | Group      | What it is                                                                                              |
| ------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------- |
| `slot:hero` ×4                                         | `featured` | white face, violet glow (blur 26), deep violet glow (blur 70), dark shadow (blur 12)                    |
| `orb 1`–`orb 3`                                        | `featured` | radial-gradient glass orbs that pop with overshoot at frames 7, 9 and 11                                |
| `violet haze` (`color:haze`)                           | `featured` | 1200 × 460 deep violet `#3B1C8C` ellipse at 60 %, blur 90, behind the word                              |
| `ribbon`, `ribbon gloss`, `ribbon echo`, `ribbon glow` | `featured` | one cubic path, drawn with trim paths: body 68 px gradient stroke, 12 px gloss, 18 px echo, 150 px glow |
| `slot:card-title`                                      | `card`     | Instrument Serif Italic 96 px, ink `#1B1530`, left-aligned at x 200, baseline 360                       |
| `row 1`, `row 2` (`color:row`), `row N check`          | `card`     | lilac row pills, skeleton bars and check dots that fill violet at frames 7 and 10                       |
| `card` (`color:card`), `card shadow`, `card dots`      | `card`     | 760 × 470 cream `#F4EEE3` card (y 220–690), radius 44, soft shadow, three dots                          |
| `slot:tile`                                            | `tile`     | Inter SemiBold 80 px, white, left-aligned at x 330, baseline 177                                        |
| `tile` (`color:glass`), `tile tint`, `tile shadow`     | `tile`     | 700 × 124 frosted pill (y 88–212), lilac rim, violet gradient tint                                      |
| `tile icon` (`color:accent`)                           | `tile`     | violet `#7B4DFF` dot with a white four-point sparkle                                                    |
| `featured-group`, `card-group`, `tile-group`           | root       | precomps that carry each group's in/out motion                                                          |

`color:` names: `color:haze`, `color:card`, `color:row`, `color:glass`, `color:accent`.

## Markers and motion (30 fps)

| Group      | `in`           | `hold`      | `out`          | Motion                                                                                                                         |
| ---------- | -------------- | ----------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `featured` | 0–12 (400 ms)  | 12 (frozen) | 13–22 (300 ms) | ribbon draws on over 11 frames; word rises 30 px, scales 94→100 %, fades in; ribbon wipes off and word fades to 103 % in `out` |
| `card`     | 25–37 (400 ms) | 37 (frozen) | 38–46 (267 ms) | card rises 40 px, scales 96→100 %, fades in; rows tick in turn; fades and shrinks to 98 % in `out`                             |
| `tile`     | 49–57 (267 ms) | 57 (frozen) | 58–64 (200 ms) | pops from 60 % with an overshoot to 106 %, then settles; shrinks to 90 % and fades in `out`                                    |

A hard cut anywhere in `out` just removes a fading cue.

## Limits

- Text is kept out of the bottom 20 % and the right 12 %: `featured` fits x 130–950, the card
  title x 200–800, the tile text x 330–850.
- `featured` "collaboration" (13 letters) shrinks to about 167 px to fit. 16 letters of italic
  serif fit at the 115 px floor.
- The card and tile are fixed in place. In a tight close-up, where the head top is above y ≈ 560
  in design pixels, the head covers the lower card rows, and a head above y ≈ 300 also covers the
  card title.
- Most of the ribbon runs behind the speaker. On a wide hijab or wide shoulders only the lower-left
  and upper-right ends show, as in the preview.
- The haze is a plain blurred ellipse. On bright walls its edge reads as a soft violet band.

## Missing engine features

| Look in the catalogue                                | Drafted here as                      | Needs                                       |
| ---------------------------------------------------- | ------------------------------------ | ------------------------------------------- |
| real glass: backdrop blur, refraction, specular      | flat translucent fills and gradients | F1 effects (backdrop blur, glow shader)     |
| card rows that light up as they are said             | decorative rows that tick on in `in` | F3 list binder (`card-lines`)               |
| headline with one italic accent word in a sans line  | the accent word only                 | F2 emphasis font, or a two-layer binder     |
| icons chosen per tile                                | one fixed sparkle icon               | F12 icon set and an icon slot               |
| search bar typing the next words                     | not drafted                          | F15 typing                                  |
| abstract violet scenes with no person, cursor clicks | not drafted                          | F6 scene inserts                            |
| slow looping ribbon motion while the word holds      | frozen hold                          | a hold that loops into `out` without a jump |

## Fonts and licences

| File (`fonts/`)              | Source                                                                                                                                                                                   | Licence                                 | SHA-256                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------ |
| `InstrumentSerif-Italic.ttf` | `google/fonts` `ofl/instrumentserif` at `4662aa00aa3cbe69de11428b65ead922c2ab9683` (the commit render's font library pins for Instrument Serif; the library lists only the Regular face) | SIL OFL 1.1 (`OFL-InstrumentSerif.txt`) | `08939b8bdf534afec24ae0ef5e03f948940cd9a8fe08e7fecbad040e62327385` |
| `Inter-SemiBold.ttf`         | render's bundled `library/inter`                                                                                                                                                         | SIL OFL 1.1 (`OFL-Inter.txt`)           | `78a843fade9d4612a5567302fb595b56976eb5fcebf4fea5a5912d638bafcde3` |

## Verification

- `pnpm style:check draft-spiral` (a temporary copy in `styles/draft-spiral/`, since deleted):
  every line `pass` (files, fonts, captions.json, slots, render, preview).
- A full-slot render of talking-head-01 with `slots.schema.full.json` (2 featured, 1 card,
  2 tiles) rendered with no issues. That script lives outside the repo.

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
