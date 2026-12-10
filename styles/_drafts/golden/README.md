# Golden (scaffold: waiting for the designer's Lottie files)

**SCAFFOLD.** Engineering set up this folder (slots, hook presets, stand-in captions, fonts,
guide) so the motion designer only adds Lottie files. It lives in `styles/_drafts/`, which the
engine never lists (style ids have no `_`), so nothing defaults to it while it cannot render.
`REELSMITH_STYLES_DIR=styles/_drafts pnpm style:check golden` fails on the missing
`template.json`, then on the missing `hooks/<preset>.json` files, and nothing else. When the
designer's files pass that check, move the folder to `styles/golden/` (with the lead's go-ahead).

Design brief: [`docs/styles/hook-pack-brief.md`](../../../docs/styles/hook-pack-brief.md) (the hook
cards) and the Golden spec in `docs/research/style-catalogue.md`, section 3 (the whole style).

## What it will look like

Editorial and warm. On each thought, one serif word (Instrument Serif) stands behind the
speaker in warm gold with a soft bloom; the reel opens on a serif hook card; captions are
sentence-case DM Sans with the spoken word in gold. Nothing moves faster than 200 ms: fades and
gentle drifts, no side fly-ins.

Layer order (engine): footage → featured word → speaker cut-out → hook card → captions.

## Files

| File                     | State                 | What it is                                                                                               |
| ------------------------ | --------------------- | -------------------------------------------------------------------------------------------------------- |
| `slots.schema.json`      | ready                 | `featured` (anchored-text, behind the speaker) and the optional `hook` slot (decision 0013).             |
| `hooks.json`             | ready                 | Seven hook presets, palettes, positions and limits (brief, designs 1–7).                                 |
| `captions.json`          | ready, stand-in       | Base caption look and three presets (below).                                                             |
| `fonts/`                 | ready                 | Instrument Serif Regular and DM Sans Bold with their OFL licences (below).                               |
| `GUIDE.md`               | ready                 | How an agent plans a Golden reel; sent to agents once the style loads.                                   |
| `template.json`          | **designer, missing** | The featured serif word (layers below).                                                                  |
| `hooks/<preset>.json` ×7 | **designer, missing** | One Lottie per hook preset: `serif-title`, `halo`, `ribbon`, `card`, `underline`, `pull-quote`, `frame`. |
| `preview.mp4`            | designer, optional    | Only with a clip whose licence allows bundling (see Mural's README).                                     |

## `template.json` (the featured word)

Same slot shape as Mural, so the agent-side rules carry over:

| Layer or marker                  | What it is                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `slot:hero` (one or more layers) | Instrument Serif, mixed case, point text centred at x 540; a sharp layer plus any bloom copies, all filled.                                                  |
| `color:accent`, `color:glow`     | Fill effects: the word (`#E8B45A`) and its bloom (`#FFCF8A`). The engine does not fill colour slots on featured cues yet, so these are the designed colours. |
| `featured.in` / `.hold` / `.out` | In: fade and drift down 24 px over 400 ms with the bloom; hold still (0 frames); out: fade over 250 ms.                                                      |

Slot rules (in `slots.schema.json`): fitted to 820 px (x 130–950), floor 77 px, placed so the
word overlaps the head by 40 px, at most 16 characters, 1–12 cues.

## Hook presets (`hooks.json`)

All at 1080 × 1920, positions `upper` 520, `middle` 860, `top` 330, 3000 ms by default
(1500–5000), captions hidden while the card shows. Fonts, sizes, layers, motion and measured
widths are in the brief.

| Preset                  | Look                                        | Lines × chars | Palettes (`color:` names)                        |
| ----------------------- | ------------------------------------------- | ------------- | ------------------------------------------------ |
| `serif-title` (default) | Serif lines over a soft dark shade          | 3 × 60        | `cream`, `gold`, `paper` (`text`, `shade`)       |
| `halo`                  | Short serif lines, warm bloom behind        | 2 × 32        | `gold`, `rose`, `sage` (`text`, `glow`, `shade`) |
| `ribbon`                | DM Sans capitals on a gold ribbon per line  | 3 × 40        | `gold`, `cream`, `ink` (`plate`, `text`)         |
| `card`                  | Serif lines on one paper card               | 3 × 60        | `paper`, `rose`, `night` (`plate`, `text`)       |
| `underline`             | DM Sans capitals, gold rule under each line | 3 × 36        | `gold`, `rose` (`text`, `accent`, `shade`)       |
| `pull-quote`            | Serif lines under a big gold quote mark     | 3 × 60        | `gold`, `sage` (`text`, `accent`, `shade`)       |
| `frame`                 | Spaced serif capitals in a thin gold frame  | 3 × 40        | `gold`, `rose` (`text`, `accent`, `shade`)       |

Every text colour reaches at least 8.7 : 1 against its plate or shade (WCAG 2.2).

## Captions (`captions.json`)

> **ENGINEERING STAND-IN caption presets**, made from existing engine caption kinds (decision
> 0011); the team's caption designs replace them before a public release.

Base look: DM Sans Bold 80 px, sentence case, line height 1.25, cream `#FBF6EE` with the spoken
word in gold `#E8B45A`, a 3 px `#120D08` outline, bottom at y 1480; the second line (bilingual)
is 60 px in the same font.

| Preset           | Lines  | Highlight                                                             |
| ---------------- | ------ | --------------------------------------------------------------------- |
| `warm` (default) | 2 × 24 | Spoken word gold.                                                     |
| `karaoke`        | 2 × 24 | Fill: gold sweeps across each word while it is said, said words gold. |
| `quiet`          | 2 × 24 | No outline; rest at 70% cream, spoken word full cream, emphasis gold. |

## Fonts and licences

Both installed through the asset store (`install_assets`) from the sources render's font
library pins (`packages/render/assets/fonts/library/index.json`), SHA-256 checked:

| File                                | Source                                                                           | Licence                              |
| ----------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------ |
| `fonts/InstrumentSerif-Regular.ttf` | `google/fonts` `ofl/instrumentserif`, commit `4662aa00`; `font:instrument-serif` | SIL OFL 1.1 (`fonts/OFL.txt`)        |
| `fonts/DMSans-Bold.ttf`             | `googlefonts/dm-fonts`, commit `4412393b`; `font:dm-sans`                        | SIL OFL 1.1 (`fonts/OFL-DMSans.txt`) |

SHA-256: InstrumentSerif-Regular
`498efd461f6ddfcb7a111bf9a565709d2085d48201d501ead960d93e84ffbb88`, DMSans-Bold
`6a6924b35d757e32b21d611733d5b9a7bb6234b07b75334b0e2d2359985b26ee`.

The catalogue asks for Instrument Serif **italic** for the big word; the library has only the
regular face. Add the italic to the library (same upstream, OFL) if the designer wants it.

## Known limits

- One style per hook card: every line uses line 1's font and size, so the hero, cutaway and
  montage designs wait for the engine proposals in the brief.
- Featured-word colours are fixed in the template until the engine fills `color:` slots on
  featured cues (a Mural follow-up too).
- Nothing has been rendered yet: there are no stills until the Lottie files exist.
