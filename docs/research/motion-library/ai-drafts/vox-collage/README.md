# AI DRAFT — needs motion-designer review

**Vox Collage (parity codename), AI draft.** An agent hand-wrote `template.json` as Lottie JSON
at the Phase 2 lead's request, as a starting point for the motion designer. It is not a shipped
style and does not belong in `styles/`. Shipped styles are designer Lottie templates. Redo the
paper, tape and motion by hand, ideally with a scanned CC0 paper texture.

## What it looks like

OrionEdits' Vox Collage is a no-footage paper cut-out documentary. We cannot build that yet (see
the limits below), so this draft takes its title device and puts it over the user's footage. For
each idea, a **torn cream paper label** (`#F2EBDD`, jagged edges, a soft drop shadow), tilted
−2.5°, **slaps in** above the speaker. It carries one **big serif title word** in ink (DM Serif
Display 130 px, `#1B1A17`, sentence case). Two **semi-transparent tape strips** (`#EADFBF`, 78 %)
land a beat later on the top corners. Captions are cream serif with a gold highlight.

Catalogue reference: `docs/research/style-catalogue.md` §1 "Vox Collage" (its "big serif title
word per scene").

## Slots

| Slot       | Binder          | What the agent fills                                         |
| ---------- | --------------- | ------------------------------------------------------------ |
| `featured` | `anchored-text` | 1–12 entries `{ id, anchor: { startWord, endWord }, text? }` |

- One title word or a short phrase, at most 14 characters, on one line. `fitWidthPx: 640` is the
  paper's inner width. "collaboration" shrinks to about 106 px. The floor is 84 px
  (`minSizePx: 84`), where any real 14-character phrase fits.
- **No head placement.** The label sits at a fixed height (paper y ≈ 200–410, text baseline 340).
  With `placement: head` the label slid behind the head and the head covered the middle of the
  title, which looks broken on paper. Placement accepts only `overlapPx ≥ 0`, so it cannot say
  "sit just above the head".

## Template layers (top to bottom)

| Layer                                    | What it is                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| `tape` × 2                               | 230 × 62 rectangles at −14° and +11°. Their fill is named `color:tape`.                    |
| `slot:hero`                              | The title, tilted −2.5°. Fill effect `color:ink`.                                          |
| `paper`                                  | The torn label: a fixed, hand-tuned jagged path (no randomness). Fill named `color:paper`. |
| `paper-shadow`                           | The same path in black, offset (8, 12), Gaussian blur 14, 35 %.                            |
| `color:paper`, `color:ink`, `color:tape` | The colour sites. The engine fills no `color:` slots yet.                                  |
| `featured-group` (precomp)               | Carries the slap-in and drop-out. It is at rest during the hold.                           |

## Markers and motion (30 fps)

| Marker          | Frames         | Motion                                                                                                                                                                   |
| --------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `featured.in`   | 0–9 (300 ms)   | The label drops from 128 % and −7°, overshoots to 97 % and +0.8° at 200 ms, then settles. Visible within 67 ms. The tape slaps on at 167–267 ms (135 → 100 %, fades in). |
| `featured.hold` | 9, 0 frames    | Frozen.                                                                                                                                                                  |
| `featured.out`  | 10–16 (200 ms) | Ease-in: falls 36 px, turns +4°, fades out.                                                                                                                              |

## Captions (`captions.json`)

DM Serif Display 92 px, line height 1.12, sentence case. Colour `#F5EEDC`, a `#FFC94D` highlight
on the spoken word, a 6 px `#1B1A17` stroke, and the bottom at y 1480.

## Fonts and licences

| File                               | Source                                                                                                   | SHA-256                                                            | Licence                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------- |
| `fonts/DMSerifDisplay-Regular.ttf` | `google/fonts` `ofl/dmserifdisplay` at `4662aa00` (render library index URL; checksum matches the index) | `8cc3643535edf039aa5d95440a8542735e9197e4f4b8d9303e980fefbf5ab616` | SIL OFL 1.1 (`fonts/OFL.txt`) |

## Checked

`pnpm style:check draft-vox-collage`: every line `pass`. The report has no issues. Checked by eye
on talking-head-01, 9:16. The label stays clear of the face, and the tape stays inside x 950.

## Known limits and missing engine features

- **Fixed height.** On a clip framed with the head near the top (head top above y ≈ 420 on the
  1080 × 1920 design), the label overlaps the head. The fix is a placement mode that keeps a gap
  above the head (`overlapPx < 0`, or `to: above-head`).
- **The paper is a flat vector.** A real Vox look needs a scanned paper texture with grain and
  fibres, plus a CC0 asset slot.
- **Cream on a white wall** has low contrast. The shadow carries the edge.
- **Missing for Vox Collage parity:** this is mostly engine work, not template work.
  - A no-footage story mode: P2-10.
  - Scene sequencing for the paper city, maps, charts, calendar and newspaper scenes: F6.
  - The user's own images: F4.
  - A virtual camera flying along a map arc: F16.
  - The dusk-to-dawn grade: F13.
  - An SFX on every scene event: 4 sounds exist, more CC0 assets needed.
  - The label could become the per-scene title card once scenes exist.
- Only 9:16 was rendered.
