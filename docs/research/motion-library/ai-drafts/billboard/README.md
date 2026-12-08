# AI DRAFT — needs motion-designer review

**Billboard (parity codename), AI draft.** An agent hand-wrote `template.json` as Lottie JSON at
the Phase 2 lead's request, as a starting point for the motion designer. It is not a shipped
style and does not belong in `styles/`. The project rule still stands: shipped styles are
designer Lottie templates. Redo the motion, easing and colour by hand before anything ships.

## What it looks like

For each phrase the agent picks, one **huge neon-lemon word** (`#F4FF52`, Bebas Neue, upper
case, 340 px) sits behind the speaker's head. Its fill is translucent (80 %), so the room shows
through the letters, and a solid 5 px lemon outline keeps the shape crisp. The word **flies in
from the left**, **pulses** (fill 80 % → 50 % → 80 %) while it is said, and **flies off to the
right**. Thin white captions (Inter SemiBold) light the spoken word in lemon.

How it differs from `styles/mural`: condensed Bebas, not Anton; a translucent fill with an
outline, not a solid glow; a sideways fly-through, not a rise; a pulsing hold, not a frozen one.

Catalogue reference: `docs/research/style-catalogue.md` §1 "Billboard".

## Slots

| Slot       | Binder          | What the agent fills                                         |
| ---------- | --------------- | ------------------------------------------------------------ |
| `featured` | `anchored-text` | 1–12 entries `{ id, anchor: { startWord, endWord }, text? }` |

- One word per phrase, at most 14 characters (`text.maxLength`). The text stays on one line.
- `fitWidthPx: 820` (safe box x 130–950). A 4-letter word stays at 340 px. "collaboration"
  shrinks to about 164 px, and "transformation" to about 147 px. The floor is 140 px
  (`minSizePx: 140`). Widths were measured from the font's advances, without kerning.
- `placement: { to: head, overlapPx: 35 }`: the baseline sits 35 design px below the head top,
  so the head overlaps the bottom of the word. I chose 35 because a shrunk word is shorter and a
  bigger overlap hides most of it.

## Template layers

| Layer                      | What it is                                                                                                       |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `slot:hero` #1 (outline)   | Stroke-only text, 5 px, lemon, stroke over fill. Fill effect `color:accent`.                                     |
| `slot:hero` #2 (fill)      | Lemon fill; its opacity carries the pulse. Fill effect `color:accent`.                                           |
| `slot:hero` #3 (shadow)    | Black copy offset (8, 10), Gaussian blur 16, 40 %. Keeps the word readable on a white wall.                      |
| `color:accent`             | The lemon on #1 and #2. The engine fills no `color:` slots yet.                                                  |
| `featured-group` (precomp) | Carries the fly-in and fly-out. It is at rest (position = anchor, 100 %) during the hold, as placement requires. |

## Markers and motion (30 fps)

| Marker          | Frames         | Motion                                                                                                           |
| --------------- | -------------- | ---------------------------------------------------------------------------------------------------------------- |
| `featured.in`   | 0–9 (300 ms)   | Flies in from x −460: scale-x 135 → 98 % (a fake motion smear), overshoots 14 px, settles. Fades in over 100 ms. |
| `featured.hold` | 9, 8 frames    | Loops a 267 ms pulse: fill opacity 80 → 50 → 80 %. The loop is seamless.                                         |
| `featured.out`  | 17–25 (267 ms) | Ease-in fly-off to x +1540 with scale-x 100 → 130 %, fading over the last 133 ms.                                |

## Captions (`captions.json`)

Inter SemiBold 80 px, line height 1.18, sentence case. White text, a `#F4FF52` highlight on the
spoken word, a 4 px `#111111` stroke, and the bottom at y 1480.

## Fonts and licences

| File                          | Source                                | SHA-256                                                            | Licence                                 |
| ----------------------------- | ------------------------------------- | ------------------------------------------------------------------ | --------------------------------------- |
| `fonts/BebasNeue-Regular.ttf` | render's bundled `library/bebas-neue` | `08e4623805102d819f58601e46e345648846075e363b2ceb23313c2d1c83ec73` | SIL OFL 1.1 (`fonts/OFL-BebasNeue.txt`) |
| `fonts/Inter-SemiBold.ttf`    | render's bundled `library/inter`      | `78a843fade9d4612a5567302fb595b56976eb5fcebf4fea5a5912d638bafcde3` | SIL OFL 1.1 (`fonts/OFL-Inter.txt`)     |

## Checked

`pnpm style:check draft-billboard` (copied temporarily to `styles/draft-billboard/`): every line
`pass` (files, fonts, captions.json, slots, render, preview). The report has no issues. Checked by
eye on talking-head-01, 9:16 only, with the auto recipe ("collaboration") and with a short word
("grow").

## Known limits and missing engine features

- **Hold jump.** When the anchored words end mid-pulse, `out` starts from its own first frame
  (80 %), so the fill can jump from 50 % to 80 % for one frame. The fly-off starts at once, which
  hides most of it.
- **The fly-in and fly-out cross the safe edges.** The word is moving and fading, but a designer
  should decide whether this is acceptable.
- **Weak contrast on white or yellow walls.** The translucent fill almost vanishes there, and only
  the outline and shadow carry the word.
- **Missing for Billboard parity:**
  - Thin lead-in lines that slide in word by word: needs a list binder (F3), or support for
    optional second slots. `anchored-text` raises `SLOT_INVALID` for any annotated slot the plan
    leaves out, so a template can bind only the slots every plan fills.
  - The outlined key word **in front of** the speaker: every cue draws in the CuePass, before the
    speaker cut-out. Front-of-speaker cues need a new pass.
  - Camera locked on the head, shake after key words and whip cuts between phrases: F8 and F7.
  - Speeding up phrases: F14.
  - The zoom-out opening with the user's photos: F4 and F8.
  - Checklist rows, chat card and phone mock-up: F3, F4 and F12.
  - Colour variants: needs the engine to fill `color:accent`.
- Only 9:16 was rendered. The other four canvases were not checked.
