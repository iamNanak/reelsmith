# AI DRAFT — needs motion-designer review

**Explainer (parity codename), AI draft.** An agent hand-wrote `template.json` as Lottie JSON at
the Phase 2 lead's request, as a starting point for the motion designer. It is not a shipped
style and does not belong in `styles/`. Shipped styles are designer Lottie templates. Redo the
marks by hand: they should look hand-drawn, and these are clean vector stand-ins.

## What it looks like

The OrionEdits look is a warm cream paper board with footage cards. Without footage-in-cards we
bring a piece of that board on top of the footage instead. For the key word of a sentence, a
**cream paper card** (`#F4EFE4`, rounded, soft shadow, tilted −1.5°) settles in above the
speaker. The word, in **coral serif italic** (Instrument Serif Italic 170 px, `#E8553A`),
**slides up** onto it. A **yellow highlighter swipe** (`#FFE36E`, 85 %) wipes left to right behind
the lower half of the word, and an **ink underline** (`#1D1A16`, 8 px, slightly wavy) **draws
on** under it. Captions are bold white DM Sans with the spoken word in coral.

Catalogue reference: `docs/research/style-catalogue.md` §1 "Explainer".

## Slots

| Slot       | Binder          | What the agent fills                                         |
| ---------- | --------------- | ------------------------------------------------------------ |
| `featured` | `anchored-text` | 1–12 entries `{ id, anchor: { startWord, endWord }, text? }` |

- One key word, at most 16 characters, on one line. `fitWidthPx: 700` is the card's inner width.
  Words up to about 10 letters keep the full 170 px, and "collaboration" (13) shrinks to about
  143 px (measured from the font's advances, without kerning). The floor is 90 px
  (`minSizePx: 90`), where 16 characters fit.
- **No head placement**, for the same reason as vox-collage: the card must not slide behind the
  head. Card y ≈ 214–446, text baseline 380.

## Template layers (top to bottom)

| Layer                                                         | What it is                                                                                                                                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `underline`                                                   | An open bezier, 540 px wide, under the word. Trim path 0 → 100 % draws it on. Stroke named `color:ink`.                                                       |
| `slot:hero`                                                   | The key word. Fill effect `color:accent`. It moves (slides up 40 px), so its baseline would be read from its first keyframe if placement were ever turned on. |
| `highlighter`                                                 | A 600 × 66 rounded rectangle, scaled from its left edge. Fill named `color:highlight`.                                                                        |
| `card`                                                        | An 820 × 232 card with radius 28. Fill named `color:paper`.                                                                                                   |
| `card-shadow`                                                 | Black, offset 12 px down, Gaussian blur 18, 30 %.                                                                                                             |
| `color:accent`, `color:ink`, `color:highlight`, `color:paper` | The colour sites. The engine fills no `color:` slots yet.                                                                                                     |
| `featured-group` (precomp)                                    | Carries the card's settle and the exit. It is at rest during the hold.                                                                                        |

## Markers and motion (30 fps)

| Marker          | Frames         | Motion                                                                                                                                                                                                                                            |
| --------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `featured.in`   | 0–12 (400 ms)  | The card settles 94 → 101 → 100 % and −4° → 0° (visible within 100 ms). The word slides up 40 px and fades in at 67–267 ms. The highlighter wipes at 100–300 ms, and the underline draws at 200–400 ms. Everything has landed as the word starts. |
| `featured.hold` | 12, 0 frames   | Frozen.                                                                                                                                                                                                                                           |
| `featured.out`  | 13–19 (200 ms) | Ease-in: rises 30 px and fades out.                                                                                                                                                                                                               |

The catalogue says the marks draw on **as the word is said**. With a frozen hold they must finish
inside `in`, before the word starts. A designer could move the underline into a looping hold, but
the hold length varies and `out` always restarts from its own first frame.

## Captions (`captions.json`)

DM Sans Bold 92 px, line height 1.12, sentence case. White text, a `#FF7A59` highlight on the
spoken word, `#FFE36E` for emphasis, a 6 px `#1D1A16` stroke, and the bottom at y 1480.

## Fonts and licences

| File                               | Source                                                                                                                                      | SHA-256                                                            | Licence                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------- |
| `fonts/InstrumentSerif-Italic.ttf` | `google/fonts` `ofl/instrumentserif/InstrumentSerif-Italic.ttf` at `4662aa00`. Not in render's library index, which lists only the Regular. | `08939b8bdf534afec24ae0ef5e03f948940cd9a8fe08e7fecbad040e62327385` | SIL OFL 1.1 (`fonts/OFL-InstrumentSerif.txt`) |
| `fonts/DMSans-Bold.ttf`            | `googlefonts/dm-fonts` at `4412393b` (library index URL; checksum matches the index)                                                        | `6a6924b35d757e32b21d611733d5b9a7bb6234b07b75334b0e2d2359985b26ee` | SIL OFL 1.1 (`fonts/OFL-DMSans.txt`)          |

## Checked

`pnpm style:check draft-explainer`: every line `pass`. The report has no issues. Checked by eye on
talking-head-01, 9:16. The card is clear of the face, inside x 130–950 and below y 200, and the
staggered build reads in the right order.

## Known limits and missing engine features

- **The marks do not know the word's width.** The highlighter (600 px) and underline (540 px)
  have fixed widths, so a 4-letter word sits on a long swipe. Fixing this needs overlays sized to
  the word's box (F10), or a binder that passes the fitted text width to the template.
- **Fixed height**, the same as vox-collage: a very high head framing overlaps the card.
- **Coral on cream** is about 3.3 : 1 contrast. That is fine at 170 px; check it at the 90 px floor.
- **Missing for Explainer parity:**
  - The user's footage and stills in tilted cards on a paper board: F5 and F4.
  - A camera gliding over one tall board: F16.
  - Big type sliding up word by word as the caption: F2, per-word caption animation.
  - One or two coral italic words per caption line: F2, caption emphasis font.
  - Hand-drawn marks on the spoken caption word: F10.
  - The 1:1 default canvas exists today.
- Only 9:16 was rendered.
