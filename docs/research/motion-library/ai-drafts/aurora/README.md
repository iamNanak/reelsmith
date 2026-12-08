# Aurora (AI DRAFT — needs motion-designer review)

> **AI DRAFT — needs motion-designer review.** `template.json` was hand-written as Lottie JSON by
> an AI agent from the Aurora notes in `docs/research/style-catalogue.md` (sections 1 and 2). No
> motion designer made it. Every timing, easing, colour and position is a placeholder for the
> designer to redo or approve. It is not a shipping style and is not in `styles/`.

## What it looks like

- **Big word** (`featured`): on every thought one **warm cream word** (Inter ExtraBold,
  `#FBF3E4`, 200 px, tight tracking) sits between the speaker and the wall with a **gold aurora**
  behind it. The aurora is three large blurred amber, gold and ember ellipses that drift in
  from the sides, over a broad dark warm shade. A gold glow sits on the letters and a dark
  shadow keeps them readable on bright walls.
- **Accent line** (`accent`): one **gold italic serif** word (Instrument Serif Italic 150 px,
  `#E8B45A`) on its own line at the top, like "hard" in "Very _hard_ to make".
- **A → B cards** (`flow-a`, `flow-b`): two **dark glass cards** (820 × 170, `#17110A` at 82 %,
  thin gold rim, gold bullet) stacked at the top. A is cream Inter ExtraBold; B is gold italic
  serif, with a gold arrow that draws down from A.

Captions: Inter ExtraBold 84 px, **upper case**, warm white `#FFF8EC`, with the spoken word and
emphasis in gold `#F2C14E` and a 5 px `#120D08` stroke, bottom at y 1480.

Layer order (engine): footage → these cues → speaker cut-out → captions.

## Slots

| Slot       | Text layer    | Binder          | Entries | Text limit | Fit box / floor | Placement             |
| ---------- | ------------- | --------------- | ------- | ---------- | --------------- | --------------------- |
| `featured` | `slot:hero`   | `anchored-text` | 1–12    | 16 chars   | 820 px / 100    | head, `overlapPx` 40  |
| `accent`   | `slot:accent` | `anchored-text` | 0–8     | 18 chars   | 820 px / 77     | none (baseline y 300) |
| `flow-a`   | `slot:flow-a` | `anchored-text` | 0–4     | 16 chars   | 700 px / 77     | none (card y 145–315) |
| `flow-b`   | `slot:flow-b` | `anchored-text` | 0–4     | 16 chars   | 700 px / 77     | none (card y 385–555) |

- `featured` is the only slot in `slots.schema.json`; all four are in `slots.schema.full.json`.
- To show both cards together, anchor `flow-a` from A's first word through B's last word and
  `flow-b` to B's words. Each group shows one cue at a time, independently of the others.
- The cards use the same space as `featured`; the agent must not anchor them to overlapping
  words. `accent` (y ≈ 190–330) can show with a `featured` word on a mid-shot.

## Template layers

| Layer (`nm`)                                           | Group              | What it is                                                                            |
| ------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------- |
| `slot:hero` ×3                                         | `featured`         | cream face, gold glow `#F2C14E` (blur 34, 75 %), dark shadow (blur 16, 60 %)          |
| `glow amber`, `glow gold` (`color:glow`), `glow ember` | `featured`         | blurred (100) ellipses at y 510–600 that slide 50–60 px in and scale 70→100 %         |
| `warm dark` (`color:shade`)                            | `featured`         | 1500 × 760 `#140C05` ellipse at 50 %, blur 160, behind the glow                       |
| `slot:accent` ×3                                       | `accent`           | gold face, gold glow (blur 24), dark shadow (blur 14, 85 %)                           |
| `slot:flow-a`, `slot:flow-b`                           | `flow-a`, `flow-b` | left-aligned at x 205; A Inter ExtraBold 84 cream, B Instrument Serif Italic 104 gold |
| `card` (`color:plate`), `card shadow`, `bullet`        | `flow-a`, `flow-b` | dark glass card with a 2 px gold rim at 55 %, blurred shadow, gold dot                |
| `arrow`                                                | `flow-b`           | gold 5 px down arrow between the cards, drawn on with a trim path                     |
| `*-group`                                              | root               | precomps that carry each group's in/out motion                                        |

`color:` names: `color:glow`, `color:shade`, `color:plate` (on both cards).

## Markers and motion (30 fps)

| Group      | `in`           | `hold`      | `out`          | Motion                                                                                             |
| ---------- | -------------- | ----------- | -------------- | -------------------------------------------------------------------------------------------------- |
| `featured` | 0–12 (400 ms)  | 12 (frozen) | 13–23 (333 ms) | word rises 30 px, scales 90→100 %, fades in; the glows drift in; fades and grows to 104 % in `out` |
| `accent`   | 26–36 (333 ms) | 36 (frozen) | 37–45 (267 ms) | drifts down 24 px and fades in; fades in `out`                                                     |
| `flow-a`   | 48–58 (333 ms) | 58 (frozen) | 59–67 (267 ms) | card rises 30 px and fades in; fades in `out`                                                      |
| `flow-b`   | 70–80 (333 ms) | 80 (frozen) | 81–89 (267 ms) | same as A; the arrow draws on over frames 2–9                                                      |

Nothing moves faster than about 270 ms, which keeps the calm, warm pace of Golden in the
catalogue.

## Limits

- Text stays out of the bottom 20 % and the right 12 %: `featured` and `accent` fit x 130–950, the
  cards x 205–905.
- "collaboration" fits the 820 px box at about 130 px. Two short words (16 characters) fit at the
  100 px floor, depending on the letters.
- The cards and the accent line are fixed in place. In a close-up whose head top is above
  y ≈ 560 (design pixels), the head covers card B.
- **Light rooms:** the cream word and gold accent are low-contrast on white or cream walls. The
  dark warm shade fixes that for the big word, but it reads as a soft dark band across the top
  of the frame. On a dark room, as in the reference, it disappears. A designer should judge
  whether to keep it.
- The arrow belongs to `flow-b`, so a `flow-b` card shown without `flow-a` has an arrow
  pointing at nothing.

## Missing engine features

| Look in the catalogue                                             | Drafted here as                               | Needs                                                        |
| ----------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| captions in a dark pill, one gold keyword per phrase lit as said  | gold highlight and emphasis, no pill          | F2 caption plate/pill                                        |
| gold rim on the speaker                                           | nothing                                       | F1 effects (rim light)                                       |
| pull quotes: the strongest line large over a blurred, dimmed shot | not drafted (it would sit behind the speaker) | F13 blur and dim per range, plus a front-of-speaker cue pass |
| small upper-case labels above the card text ("EACH ONE")          | not drafted (one text layer per cue)          | a binder that fills two text layers per cue                  |
| landing-page scene, camera dive into a card with footage          | not drafted                                   | F6 scene inserts, F5 footage in a slot                       |
| gauge, rings, glowing globe behind the speaker                    | not drafted (ring exists as viz)              | viz theme for Aurora, F12 globe                              |
| amber title scenes joined by gold wipes                           | not drafted                                   | F6, F7 transitions                                           |
| real glass blur on the cards                                      | translucent dark fill                         | F1 backdrop blur                                             |

## Fonts and licences

| File (`fonts/`)              | Source                                                                                                                                                                                   | Licence                                 | SHA-256                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------ |
| `Inter-ExtraBold.ttf`        | render's bundled `library/inter`                                                                                                                                                         | SIL OFL 1.1 (`OFL-Inter.txt`)           | `e6756ad5690b77606aa62249a7b420d9902d45cae4b0048a24911fd4324b0a22` |
| `InstrumentSerif-Italic.ttf` | `google/fonts` `ofl/instrumentserif` at `4662aa00aa3cbe69de11428b65ead922c2ab9683` (the commit render's font library pins for Instrument Serif; the library lists only the Regular face) | SIL OFL 1.1 (`OFL-InstrumentSerif.txt`) | `08939b8bdf534afec24ae0ef5e03f948940cd9a8fe08e7fecbad040e62327385` |

## Verification

- `pnpm style:check draft-aurora` (a temporary copy in `styles/draft-aurora/`, since deleted):
  every line `pass`.
- A full-slot render of talking-head-01 with `slots.schema.full.json` rendered with no issues:
  2 featured, 1 accent, `flow-a` over six words with `flow-b` over the last three.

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
