# AI DRAFT — needs motion-designer review

**Layercut (parity codename), AI draft.** An agent hand-wrote `template.json` as Lottie JSON at
the Phase 2 lead's request, as a starting point for the motion designer. It is not a shipped
style and does not belong in `styles/`. Shipped styles are designer Lottie templates. Redo the
motion and the silver by hand before anything ships.

## What it looks like

On each thought, one **big brushed-silver word** (Montserrat Black, upper case, 200 px) **pops**
in behind the speaker's head with an ease-out-back overshoot (115 % → 100 %). The silver is a
real vertical gradient (white, then a dark band at mid-height, then bright again) shown through
the letters by a track matte. A dark grey edge copy 6 px lower gives it thickness, and a soft
shadow lifts it off the wall. Captions are a smaller light line (Montserrat Bold 80 px), with
the spoken word in cool steel blue.

Catalogue reference: `docs/research/style-catalogue.md` §1 "Layercut".

## Slots

| Slot       | Binder          | What the agent fills                                         |
| ---------- | --------------- | ------------------------------------------------------------ |
| `featured` | `anchored-text` | 1–12 entries `{ id, anchor: { startWord, endWord }, text? }` |

- One key word, at most 14 characters. Montserrat Black is wide, so only about 5 capitals fit
  820 px at the designed 200 px. "GROW" stays big, while "collaboration" shrinks to about 88 px
  and "transformation" to about 81 px. The floor is the contract minimum, 77 px
  (`minSizePx: 77`, `fitWidthPx: 820`). **Short words make this style.** The agent's planning
  guide should say so.
- `placement: { to: head, overlapPx: 15 }`. It is small on purpose, because a long word shrinks
  and a big overlap would hide it.

## Template layers (top to bottom)

| Layer                           | What it is                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `slot:hero` #1 (matte, `td: 1`) | White text used only as the alpha matte for the gradient below.                                    |
| `silver-gradient` (`tt: 1`)     | A 940 × 230 rectangle with a 5-stop linear gradient, y 455 → 602. Visible only inside the letters. |
| `slot:hero` #3 (edge)           | `#5E6672` copy at +6 px y. Fill effect `color:edge`.                                               |
| `slot:hero` #4 (shadow)         | Black copy at (+4, +16), Gaussian blur 18, 55 %.                                                   |
| `color:edge`                    | The edge grey. The gradient stops are fixed: a gradient fill is not a `color:` site.               |
| `featured-group` (precomp)      | Carries the pop. It is at rest during the hold.                                                    |

## Markers and motion (30 fps)

| Marker          | Frames        | Motion                                                                                                 |
| --------------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| `featured.in`   | 0–7 (233 ms)  | Scale 60 → 115 % in 67 ms (ease-out), then 115 → 100 % in 167 ms (ease-out). Opacity 0 → 100 in 67 ms. |
| `featured.hold` | 7, 0 frames   | Frozen.                                                                                                |
| `featured.out`  | 8–14 (200 ms) | Ease-in: scale 100 → 92 %, drops 20 px, fades to 0.                                                    |

The fixed gradient does not follow a shrunk word: a fitted word keeps its baseline, so it only
shows the lower part of the gradient. It still reads as silver, but a designer may want the
bands tuned.

## Captions (`captions.json`)

Montserrat Bold 80 px, line height 1.15, sentence case. Colour `#E6E9EE`, a `#8FB8FF` highlight
on the spoken word, `#C9D6FF` for emphasis, a 5 px `#0E1116` stroke, and the bottom at y 1480.

## Fonts and licences

| File                         | Source                                | SHA-256                                                            | Licence                       |
| ---------------------------- | ------------------------------------- | ------------------------------------------------------------------ | ----------------------------- |
| `fonts/Montserrat-Black.ttf` | render's bundled `library/montserrat` | `da0b09317f1ceffb9767876579b15dc4dc9f75784e678404aa80632b6771207d` | SIL OFL 1.1 (`fonts/OFL.txt`) |
| `fonts/Montserrat-Bold.ttf`  | render's bundled `library/montserrat` | `c4c8cb572a5a2c43d78b3701f4b2349684e6ca4d1557e469af6065b1e099c26c` | SIL OFL 1.1 (`fonts/OFL.txt`) |

## Checked

`pnpm style:check draft-layercut`: every line `pass`. The report has no issues. Checked by eye on
talking-head-01, 9:16, with "collaboration" and "grow". The track matte renders correctly in
Skottie.

## Known limits and missing engine features

- **Long words get small,** about 80–90 px, and still sit partly behind the head.
- **Missing for Layercut parity:**
  - Captions as a small line on top, with the key word large in serif italic: F2 (an emphasis
    font and size in `captions.json`).
  - Glass plates and notification cards next to the head: F1 (backdrop blur) plus a second slot.
    `anchored-text` rejects slots the plan leaves out, so optional slots need engine work.
  - A search bar typing in time with the voice: F15.
  - Full-screen scenes: F6.
  - Charts and globe behind the speaker: viz has some, F12 has the rest.
  - 3D fly-over: F20.
  - Silver, gold or blue variants: needs `color:` filling, and slot-able gradient stops.
- Only 9:16 was rendered.
