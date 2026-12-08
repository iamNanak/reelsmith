# Wine (AI DRAFT — needs motion-designer review)

> **AI DRAFT — needs motion-designer review.** `template.json` was hand-written as Lottie JSON by
> an AI agent from the Wine notes in `docs/research/style-catalogue.md` (sections 1 and 2). No
> motion designer made it. Every timing, easing, colour and position is a placeholder for the
> designer to redo or approve. It is not a shipping style and is not in `styles/`.

## What it looks like

- **Studio wall** (`studio`): the room is replaced by a **wine-red seamless wall**. It is a flat
  `#8E1B3A` fill with a radial shade on top: lighter behind the head, near black at the edges.
  A soft pink top light, a dark floor shade and two white four-point sparkles complete it. A
  short cream label (the topic or the creator's name) sits at the top in spaced upper-case
  Inter. The wall is drawn between the footage and the speaker cut-out, so the person mask
  replaces the room.
- **Hook word** (`featured`): a **frosted phone card** (500 × 1060, rounded, white rim, notch,
  wine tint, sheen) rises behind the head, and the hook word **writes on in gold script**
  (Pacifico, `#E8C07A`, with a warm glow) at the head top.
- **Punch word** (`punch`): near the end one **huge serif word** (Playfair Display Black,
  `#F3D9A4`, gold glow) slams in from 135 % above the head while a gold ring flashes out.

Captions: Inter ExtraBold 84 px, white, sentence case, with the spoken word in peach `#FFB38A`,
emphasis in gold `#E8C07A` and a 5 px `#2A0510` stroke, bottom at y 1480.

Layer order (engine): footage → studio wall → phone card and hook word → punch → speaker
cut-out → captions. The groups draw in schema order: `studio`, `featured`, `punch`.

## Slots

| Slot       | Text layer    | Binder          | Entries | Text limit | Fit box / floor | Placement            |
| ---------- | ------------- | --------------- | ------- | ---------- | --------------- | -------------------- |
| `studio`   | `slot:studio` | `anchored-text` | 0–2     | 12 chars   | 760 px / 77     | none (full frame)    |
| `featured` | `slot:hero`   | `anchored-text` | 1–8     | 14 chars   | 640 px / 80     | head, `overlapPx` 30 |
| `punch`    | `slot:punch`  | `anchored-text` | 0–2     | 12 chars   | 820 px / 100    | head, `overlapPx` 40 |

- `featured` is the only slot in `slots.schema.json`; all three are in `slots.schema.full.json`.
- `studio` is meant to have **one entry anchored from the first kept word to the last**, so the
  wall stays for the whole reel. It fades in over 500 ms before the first word and out over
  400 ms after the last.
- `punch` and `featured` share the space above the head: never anchor them to overlapping words.
- "A big word is never reused" is up to the agent; the schema cannot enforce it.

## Template layers

| Layer (`nm`)                                    | Group      | What it is                                                                                                         |
| ----------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------ |
| `slot:studio`                                   | `studio`   | Inter SemiBold 77 px, upper case, tracking 120, `#F6E1D0` at 72 %, centred y 175                                   |
| `wall` (`color:wall`)                           | `studio`   | full-frame flat `#8E1B3A` plus a radial shade (pink centre, near black edges)                                      |
| `top light`, `floor shade`                      | `studio`   | blurred pink ellipse at the top (16 %), blurred black ellipse at the floor (55 %)                                  |
| `sparkle`, `sparkle 2` (+ `glow`)               | `studio`   | four-point stars at (150, 430) and (950, 250) with soft pink glows                                                 |
| `slot:hero` ×3                                  | `featured` | Pacifico 150 px gold face, warm glow (blur 22), dark shadow (blur 12), with a type-on range selector (frames 3–12) |
| `phone` (`color:glass`, `color:tint`)           | `featured` | rounded card, white 8 % glass over a `#3A0A1A` 40 % tint, 3 px white rim                                           |
| `phone sheen`, `phone notch`, `phone shadow`    | `featured` | diagonal white sheen gradient, notch pill, blurred drop shadow                                                     |
| `slot:punch` ×3                                 | `punch`    | Playfair Display Black 240 px, gold glow (blur 40), dark shadow (blur 18)                                          |
| `punch ring`                                    | `punch`    | gold ellipse stroke that grows 40→150 % and fades out by the hold                                                  |
| `studio-group`, `featured-group`, `punch-group` | root       | precomps that carry each group's in/out motion                                                                     |

`color:` names: `color:wall`, `color:glass`, `color:tint`.

## Markers and motion (30 fps)

| Group      | `in`           | `hold`      | `out`          | Motion                                                                                                               |
| ---------- | -------------- | ----------- | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| `studio`   | 0–15 (500 ms)  | 15 (frozen) | 16–28 (400 ms) | the whole wall fades in, then fades out                                                                              |
| `featured` | 31–45 (467 ms) | 45 (frozen) | 46–55 (300 ms) | card rises 80 px, scales 94→100 %, fades; the word types on letter by letter; card fades and grows to 103 % in `out` |
| `punch`    | 58–66 (267 ms) | 66 (frozen) | 67–75 (267 ms) | word scales 135→100 % with ease-out and fades in over 3 frames; the ring flashes; fades to 96 % in `out`             |

## Limits

- Text stays out of the bottom 20 % and the right 12 %. Every text layer is centred at x 540 with
  a fit box of 820 px or less, so text stays within x 130–950 (the hook word within x 220–860).
- Pacifico is wide. "collaboration" fits the 640 px box at about 119 px, so the script runs a
  little past the 500 px phone card on both sides. 14 letters still fit at the 80 px floor.
- The phone card and gold script are designed for the wine wall. Shown without `studio`, for
  example with the featured-only `slots.schema.json`, they sit on the real room: on a bright
  room the tinted card looks muddy mauve and the gold reads weakly (see the style:check still).
- **The wall needs the person mask.** Without it (`MASK_UNAVAILABLE`) the opaque wall is drawn
  over the speaker and hides them. Only use `studio` when analyze reports `masks.person: ready`.
- The mask edge is the only separation between speaker and wall. There is no light wrap or rim
  light yet, so a rough mask edge shows against the flat red more than against the real room.
- The wall does not move with the camera. Punch-ins zoom the speaker but not the wall.

## Missing engine features

| Look in the catalogue                                      | Drafted here as                          | Needs                                |
| ---------------------------------------------------------- | ---------------------------------------- | ------------------------------------ |
| room replaced by a studio, velvet grade                    | opaque Lottie wall behind the cut-out    | F9 background replacement, F13 grade |
| light wrap and a thin wine rim light on the speaker        | nothing                                  | F1 effects (light wrap, rim)         |
| real frosted glass on the phone card and the glass cards   | translucent fills                        | F1 backdrop blur                     |
| red trend line falling, or gold climbing on growth words   | not drafted (use the `line-reveal` viz)  | viz theme for Wine                   |
| gold orb assembling the line, up to six fanned glass cards | not drafted                              | F3 list binder, F12                  |
| one key word per caption line in gold script               | gold `emphasisColor` in the caption font | F2 caption emphasis font             |
| gold keyword pill about every 3 s                          | not drafted                              | F2 caption plate/pill                |

## Fonts and licences

| File (`fonts/`)             | Source                                                                                          | Licence                                 | SHA-256                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------ |
| `Pacifico-Regular.ttf`      | `google/fonts` `ofl/pacifico` at `4662aa00…` (as pinned in render's font library)               | SIL OFL 1.1 (`OFL-Pacifico.txt`)        | `5b6c0d5334a7bf77dea52b975c5a0c408878c0f7115ed5b6fb151f634b7bf701` |
| `PlayfairDisplay-Black.ttf` | `google/fonts` `ofl/playfairdisplay/static` at `10a70807…` (as pinned in render's font library) | SIL OFL 1.1 (`OFL-PlayfairDisplay.txt`) | `145f22e93511706943bb9f0af3496e70ec139e89c675a9c1543301634b11262f` |
| `Inter-SemiBold.ttf`        | render's bundled `library/inter`                                                                | SIL OFL 1.1 (`OFL-Inter.txt`)           | `78a843fade9d4612a5567302fb595b56976eb5fcebf4fea5a5912d638bafcde3` |
| `Inter-ExtraBold.ttf`       | render's bundled `library/inter` (captions)                                                     | SIL OFL 1.1 (`OFL-Inter.txt`)           | `e6756ad5690b77606aa62249a7b420d9902d45cae4b0048a24911fd4324b0a22` |

The checksums match the pins in `packages/render/assets/fonts/library/index.json`.

## Verification

- `pnpm style:check draft-wine` (a temporary copy in `styles/draft-wine/`, since deleted):
  every line `pass`.
- A full-slot render of talking-head-01 with `slots.schema.full.json` rendered with no issues:
  one `studio` cue over 12.5–39.4 s, two `featured` cues and one `punch` cue.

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
