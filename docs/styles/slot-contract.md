# Style slot contract

A guide for designing a Reelsmith style (Billboard first, then Layercut) in Glaxnimate or in After
Effects with the Bodymovin exporter.

## The main idea

A style is a motion design you make once. The AI never animates anything. For each reel it only
**fills slots**: "feature the word _store_ here", "put these two lines on a card". Your template
decides how those things move, glow and blur.

```
you (designer)              AI agent (per reel)            engine (ours)
template.json  ─┐           plan.style.slots ─┐
slots.schema.json ─┴───────────────────────────┴──▶ validate ─▶ play Lottie, inject text/colour ─▶ video
```

`slots.schema.json` is the bridge. It tells the agent what it may fill in, and tells the engine
what to check before rendering. Anything not in the schema, the agent cannot touch.

Items marked **(proposal)** are suggestions from engineering. You may change them; tell us so the
template loader in `packages/render` matches.

## Folder layout

```
styles/<id>/                 # id: lowercase letters, digits, dashes, e.g. billboard
  template.json              # the Lottie export
  slots.schema.json          # what the AI may fill (JSON Schema), with x-reelsmith binders
  captions.json              # the caption look: font, size, colours (proposal)
  fonts/                     # font files, OFL licence only, with their OFL.txt
  preview.mp4                # a short render of the style on a real clip
  README.md                  # what the style looks like, its slots, any limits
```

Fonts must be OFL (most Google Fonts, e.g. Anton, Bebas Neue, Instrument Serif). Do not bundle
fonts from "free font" sites without an OFL licence, and do not use LottieFiles marketplace
animations (their licence is not open source).

## Canvas

- Design at **1080 × 1920, 30 fps** (vertical 9:16).
- The engine keeps the source frame rate in the output, so motion should not rely on an exact
  frame count. **(proposal)**
- Your Lottie draws the graphics. The engine draws the speaker footage, the person cut-out (for
  "text behind the speaker"), data visuals and the word-by-word captions in separate passes:
  `footage → your slot cues (big text) → visuals behind the speaker → speaker cut-out → other
visuals → hook card → captions`. Every slot cue is behind the speaker except the hook card,
  which is in front (see "Hook card"); captions are always on top.

## Naming replaceable layers (proposal)

The engine finds what to replace by **layer name** (the `nm` field in the exported JSON).

| Layer name     | What it is               | What the engine does                             |
| -------------- | ------------------------ | ------------------------------------------------ |
| `slot:<name>`  | a text layer             | replaces the text, e.g. `slot:hero` gets "store" |
| `color:<name>` | a fill, or a Fill effect | replaces the colour, e.g. `color:accent` → lime  |

Rules:

- Names are lowercase letters, digits and dashes after the prefix.
- Every `slot:` and `color:` name used in the template appears in your README.
- Keep the text layer's font, size and animation as you designed them; the engine changes the
  characters, and may **shrink** the size to fit the box (see "Text that fits its box" below).
  It never grows the size, and never changes motion or colour. It changes position only when
  the slot asks for placement from the head (see "Placing the cue from the head" below), and then
  it moves the whole cue up or down and nothing else.
- Layers without these prefixes are never changed.

## Timing: words, not seconds

The AI does not write times. It points at transcript words by index, with an **anchor**:
`{ "startWord": 7, "endWord": 7 }` means "while word 7 is being spoken". The engine turns that
into the right moment in the final reel, after cuts. So your animation should have an **in**, a
**hold** that can stretch, and an **out**, marked with Lottie markers.

### Markers (proposal)

Add three markers to the Lottie timeline. A marker has a start frame and a duration.

| Marker          | What the engine does                                                                       |
| --------------- | ------------------------------------------------------------------------------------------ |
| `featured.in`   | Plays at normal speed and **ends exactly when the first anchored word starts**.            |
| `featured.hold` | Covers the time the words are spoken. Duration 0 = freeze on that frame; longer = loop it. |
| `featured.out`  | Plays at normal speed right after the last anchored word ends.                             |

- The part before the dot is the slot name (`featured`, `cards`), so one template can hold
  several cue groups. A template with only one group may use plain `in`, `hold`, `out`.
- The three must be in order and must not overlap.
- Timing is in milliseconds, so the same template works for 30 fps and 60 fps clips.
- Only one cue per group is on screen. If the next word's `in` starts before the current `out`
  finishes, the current cue is cut at that moment. Design the `out` so a hard cut still looks fine.
- If a word is near the start of the reel, the engine starts part-way into the `in`.

## Example: Billboard

One huge glowing word per phrase, behind the speaker's head. Slot `featured`: which words to show.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": ["featured"],
  "properties": {
    "featured": {
      "type": "array",
      "minItems": 1,
      "maxItems": 12,
      "x-reelsmith": { "binder": "anchored-text", "textLayer": "hero" },
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "anchor"],
        "properties": {
          "id": { "type": "string", "pattern": "^[a-z0-9-]{1,40}$" },
          "anchor": {
            "type": "object",
            "additionalProperties": false,
            "required": ["startWord", "endWord"],
            "properties": {
              "startWord": { "type": "integer", "minimum": 0 },
              "endWord": { "type": "integer", "minimum": 0 }
            }
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 24,
            "description": "Optional. Shown instead of the spoken words, e.g. '100' for 'hundred'."
          }
        }
      }
    }
  }
}
```

How a plan fills it (from [`docs/examples/billboard-plan.json`](../examples/billboard-plan.json)):

```json
"style": {
  "id": "billboard",
  "slots": {
    "featured": [
      { "id": "f-nobody", "anchor": { "startWord": 0, "endWord": 0 } },
      { "id": "f-store", "anchor": { "startWord": 7, "endWord": 7 } },
      { "id": "f-orders", "anchor": { "startWord": 12, "endWord": 12 } }
    ]
  }
}
```

The engine plays your `slot:hero` animation once per entry, with the word's text.

- The text is the **spoken** word from the transcript with edge punctuation removed
  (`store.` → `store`), or the entry's `text` when the agent sets one. Caption dictionary fixes
  (`captions.replace`) do apply, since a misheard name is wrong everywhere; an anchor that starts
  inside a replaced phrase shows the whole phrase once. Per-word caption overrides do not
  change it.
- Text longer than `maxLength` (24 here) is an error that asks the agent to set a shorter `text`.

## Binder annotation: `x-reelsmith` (proposal)

`x-reelsmith` on a slot property tells the engine which built-in code ("binder") turns that slot
into animation cues. JSON Schema ignores it when checking the plan.

| Field        | Meaning                                                                        |
| ------------ | ------------------------------------------------------------------------------ |
| `binder`     | `anchored-text` (Billboard). `card-lines` (Layercut) comes later.              |
| `textLayer`  | The text layer to fill, without the `slot:` prefix, e.g. `hero` → `slot:hero`. |
| `maxChars`   | Optional. Longest text that fits; defaults to the item's `text.maxLength`.     |
| `fitWidthPx` | Optional. Box width for point text; the text shrinks to fit it (see below).    |
| `minSizePx`  | Optional. Smallest size it may shrink to; default half the designed size.      |
| `placement`  | Optional. `{ "to": "head", "overlapPx": 40 }`: place each cue from the head.   |

### Text that fits its box

A long word ("collaboration") must not run off your card. Before the cue plays, the engine
measures the filled text in the exact font file the Lottie player will use (your `fonts/` file,
or the bundled Noto fallback for Devanagari or emoji text) and, if it is too wide, scales the
text document's size `s` and line height `lh` down by the same factor.

- **The box.** Box (paragraph) text uses its own width `sz[0]`; there each word must fit, since
  the player wraps lines itself. Point text uses `fitWidthPx` from the binder annotation, and
  each line must fit. With neither, nothing changes.
- **The floor.** `minSizePx`, default half the designed size, never below 4% of the design
  height (77 px on 1080 × 1920; and never
  above the designed size). Text still too wide at the floor is drawn at the floor and the
  render report warns `CUE_TEXT_OVERFLOW` with the slot and the text.
- Only `s` and `lh` change, and only downwards. Short text keeps the designed size.

### Placing the cue from the head

A word drawn at a fixed height suits a mid-shot, but in a close-up the head sits higher and the
person cut-out hides the word. With `"placement": { "to": "head", "overlapPx": 40 }` the engine
moves each cue of the slot so that the text layer's baseline sits `overlapPx` (design pixels)
below the top of the speaker's head: the head overlaps the word a little but does not hide it.

- **Only a move.** The whole cue (every layer, glow included) shifts up or down. Size, motion,
  timing and colour stay as you designed them. Without `placement`, nothing changes.
- **Your baseline.** The engine reads it from the `slot:<textLayer>` text layer: its position y
  (the first keyframe if it moves), taken as unmoved by the precomp or group around it at the
  hold. How tall the letters are comes from the font's `ascent` share of the text size (the whole
  size when the font has none). A placed text layer without a readable position or size is
  `TEMPLATE_INVALID`.
- **The head top** comes from analyze's face track: the face box top minus 0.42 face heights for
  hair or a headscarf (measured against the person mask on the golden clips: 0.33 for short hair,
  0.51 for a hijab; 0.42 is the midpoint, so a head is off by at most about 0.09 face heights).
  Pick `overlapPx` with that in mind; Mural uses 40.
- **One place per cue.** The head top is the median over the time the cue is on screen, so the
  word never jitters while it shows.
- **Limits.** The word's top stays at least 4% of the frame height below the top edge, and its
  baseline stays above the caption block (two caption lines) with the captions' padding to spare,
  or above the safe box bottom when the reel has no captions.
- **No face.** Without a face track the cues keep your height and the render report warns
  `CUE_PLACEMENT_NO_FACE`; a cue with no face seen while it shows keeps your height silently. The
  render never fails for this.
- **Other canvases.** The face goes through the same cover fit as the footage, and `overlapPx`
  scales with the design like everything else, so 16:9, 1:1, 4:5 and 4:3 work the same way.
- **Camera moves** (punch-ins) are not taken into account yet: a zoomed shot moves the head while
  the word stays put.

The markers for the slot are `<slot>.in/hold/out` (here `featured.in` …). Before rendering, the
engine checks that the template has the text layer and the markers, and reports a clear error
(`TEMPLATE_SLOT_MISSING`, `TEMPLATE_INVALID`) if not.

## Caption look: `captions.json`

Word-by-word captions are drawn by the engine, not by Lottie, so they stay exactly on the spoken
words. The style chooses how they look:

```json
{
  "font": "fonts/Anton-Regular.ttf",
  "sizePx": 96,
  "lineHeight": 1.15,
  "color": "#FFFFFF",
  "highlightColor": "#C6FF00",
  "emphasisColor": "#FFD400",
  "stroke": { "color": "#000000", "widthPx": 6 },
  "bottomY": 1480,
  "uppercase": false
}
```

The file is optional; without it captions use the default look (Noto Sans Bold 88 px, white,
yellow `#FFD600` highlight, no stroke). With it, every field is checked before any render:

| Field                     | Rule                                                                                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `font`                    | Required. `fonts/<file>.ttf` or `.otf` in this style folder, else `FONT_MISSING`.                                                                                                                                            |
| `sizePx`                  | Required. At least 4% of the design height (77 on 1080 × 1920).                                                                                                                                                              |
| `lineHeight`              | Required. Above 0, a share of `sizePx`.                                                                                                                                                                                      |
| `color`, `highlightColor` | Required. `#RRGGBB` or `#RRGGBBAA`. The spoken word uses `highlightColor`.                                                                                                                                                   |
| `emphasisColor`           | Optional. Words the plan marks as emphasis; `highlightColor` when absent.                                                                                                                                                    |
| `stroke`                  | Optional. `{ color, widthPx }`, drawn under the fill; `widthPx: 0` means no stroke.                                                                                                                                          |
| `bottomY`                 | Required. The base look's two lines of `sizePx × lineHeight` must fit in the safe box above it (y 0–1536 on 1080 × 1920). Each preset is checked with its own line count (`lines`), plus its plate padding and pop headroom. |
| `uppercase`               | Required. `true` upper-cases the text before layout (`ß` → `SS`; Devanagari as is).                                                                                                                                          |

All sizes are design pixels on the style's design canvas (its template's `w × h`), checked
there; each output canvas scales the look like the rest of the style. Any other key, or a bad
value, is `CAPTIONS_INVALID` with the field name. Your caption font is
tried first; characters it lacks fall back to the bundled Noto Sans, Noto Sans Devanagari and
Noto Emoji (never system fonts).

Fixed by the engine for every style: a new page after a pause of 400 ms or a sentence end; text
shrinks to fit the safe box but never below 77 px; a word that still does not fit wraps mid-word
with a warning. Devanagari and emoji fall back to bundled Noto fonts, so your font only needs
Latin.

### Caption presets (`captions.json` v2)

A style may ship several named caption looks, **presets**. The agent picks one by name in the plan
(`captions.preset`); it never writes colours or motion. The fields above stay the **base** look;
two more top-level keys add the presets:

```json
{
  "font": "fonts/Anton-Regular.ttf",
  "sizePx": 88,
  "lineHeight": 1.15,
  "color": "#FFFFFF",
  "highlightColor": "#FFE14D",
  "stroke": { "color": "#111111", "widthPx": 5 },
  "bottomY": 1480,
  "uppercase": true,
  "defaultPreset": "classic",
  "presets": {
    "classic": { "label": "Classic", "description": "Two lines, the spoken word in yellow" },
    "karaoke-box": {
      "label": "Karaoke box",
      "lines": { "max": 1, "chars": 18 },
      "color": "#111111",
      "highlightColor": "#B3122E",
      "treatment": {
        "kind": "box",
        "shape": "line",
        "color": "#FFE14D",
        "radiusPx": 18,
        "padX": 24,
        "padY": 6
      },
      "highlight": { "kind": "karaoke", "upcomingColor": "#6B5A10" }
    },
    "word-pop": {
      "label": "Word pop",
      "lines": "word",
      "sizePx": 120,
      "treatment": { "kind": "strong" },
      "highlight": { "kind": "pop", "scale": 1.15, "ms": 180 }
    }
  }
}
```

- **No `presets`:** the style has one implicit preset, `default`, which is exactly the base look
  (2 lines × 18, soft shadow, the stroke if any, colour highlight). **No `captions.json`:** the
  implicit `default` uses the default look above. Old styles and old plans render unchanged.
- `presets` must hold at least one preset; `defaultPreset` must name one of its keys. Preset ids
  are 1–40 of `a-z`, `0-9` and `-`.
- A preset is the base look with its own fields laid over it. A preset with no overrides (only a
  `label`) is the base look exactly.

A preset may set these fields:

| Field                                                                                                        | Rule                                                                                                     |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `label`                                                                                                      | Required. Non-empty; shown to agents by `list_assets`.                                                   |
| `description`                                                                                                | Optional. One line for agents: when to pick it.                                                          |
| `lines`                                                                                                      | `{ max: 1 \| 2, chars: 8–28 }` or `"word"` (one caption unit per page). Default `{ max: 2, chars: 18 }`. |
| `treatment`                                                                                                  | What sits behind the text; see below. Default `{ kind: "soft" }`.                                        |
| `highlight`                                                                                                  | How the spoken word stands out; see below. Default `{ kind: "colour" }`.                                 |
| `font`, `sizePx`, `lineHeight`, `color`, `highlightColor`, `emphasisColor`, `stroke`, `bottomY`, `uppercase` | As in the base table. `sizePx` is at most 160.                                                           |
| `wobble`                                                                                                     | `{ deg: 0.5–3, px: 0–8 }`: every word at a fixed tilt and vertical nudge from an engine pattern.         |
| `emphasisGradient`                                                                                           | `{ from, to }` (`#RRGGBB`): emphasis words, unless spoken, are filled left to right with it.             |
| `emphasisScale`                                                                                              | 1.05–1.30: emphasis words drawn this much bigger, room kept as for pop. Not with the `pop` highlight.    |

**Treatments** (`treatment.kind`):

| Kind      | Behind the text                                                                                                                                                                                                                                                                                       |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none`    | Nothing (the stroke still draws, if any).                                                                                                                                                                                                                                                             |
| `soft`    | Today's soft shadow, plus the stroke.                                                                                                                                                                                                                                                                 |
| `strong`  | A heavier fixed shadow, plus the stroke.                                                                                                                                                                                                                                                              |
| `outline` | The stroke and no shadow. Needs a `stroke` with `widthPx` above 0.                                                                                                                                                                                                                                    |
| `glow`    | A coloured halo instead of a shadow: `{ kind: "glow", color: "#RRGGBB", blurPx: 4–40 }`, plus the stroke. Lines are laid out a third of `blurPx` in from the safe box so the bright core stays inside.                                                                                                |
| `box`     | An opaque rounded plate: `{ kind: "box", shape: "line" \| "block" \| "word", color: "#RRGGBB", radiusPx, padX, padY }` (px, 0 or more). `line` is one plate per line, `block` one per page, `word` one per drawn word (keep `padX` under half a word gap so plates stay apart). No stroke on a plate. |

**Highlights** (`highlight.kind`). In every kind except `keyword`, emphasis words use
`emphasisColor ?? highlightColor`.

| Kind      | Fields                                                                                                                              | What it does                                                                                                                                                                                                                                                                                                                                                  |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none`    |                                                                                                                                     | No spoken-word tracking.                                                                                                                                                                                                                                                                                                                                      |
| `colour`  |                                                                                                                                     | The spoken word in `highlightColor` (the classic look).                                                                                                                                                                                                                                                                                                       |
| `box`     | `color: "#RRGGBB"`                                                                                                                  | An opaque pill in `color` behind the spoken word; its text in `highlightColor`.                                                                                                                                                                                                                                                                               |
| `karaoke` | `upcomingColor: "#RRGGBB"`                                                                                                          | On each page: words already said in `color`, the spoken word in `highlightColor`, words still to come in `upcomingColor`. Each page starts over.                                                                                                                                                                                                              |
| `pop`     | `scale` 1.05–1.20, `ms` 120–300, optional `spacing` `"keep"` (default) or `"full"`, optional `curve` `"bump"` (default) or `"slam"` | The spoken word in `highlightColor`, scaled up and back by a fixed engine curve, timed from the first frame that shows it. Cut short at a page end. `keep`: growth capped so a quarter of the word gap stays clear. `full`: words are spaced for the full peak, so lines wrap sooner. `slam`: the word lands at its peak on its first frame and settles to 1. |
| `reveal`  |                                                                                                                                     | Words appear as they are said, each already in its final place (nothing reflows); the spoken one in `highlightColor`. Plates are full size from the first word.                                                                                                                                                                                               |
| `keyword` | `style: "colour"`, or `style: "pill"` + `color: "#RRGGBB"`                                                                          | No spoken-word tracking. The plan's emphasis words (`captions.emphasis`) get the highlight for the whole page: text in `highlightColor`, on a pill in `color` for `pill`. Without emphasis words the plan gets `CAPTION_KEYWORD_NO_EMPHASIS`.                                                                                                                 |
| `fill`    |                                                                                                                                     | Karaoke wipe: words already said in `highlightColor`; the spoken word fills left to right from its resting colour to `highlightColor` over the time it is said; words to come in `color` (emphasis words in `emphasisColor ?? highlightColor`).                                                                                                               |
| `marker`  | `color: "#RRGGBB"`, `ms` 80–400                                                                                                     | A flat highlighter bar in `color` sweeps left to right behind the spoken word over `ms` (eased), from the first frame that shows it; the text under the bar turns `highlightColor` as it passes.                                                                                                                                                              |
| `build`   | `ms` 120–600, `risePx` 0–40                                                                                                         | Like `reveal`, plus each word fades in and rises `risePx` into place over `ms` (eased) as it is said. The paint keeps `risePx` of room below the lines.                                                                                                                                                                                                       |

Checks when the style loads (`CAPTIONS_INVALID`, naming the preset and field):

- plate, pill and `upcomingColor` colours are opaque `#RRGGBB`;
- `line` plates must not overlap the next line: `padY × 2` stays under the gap between lines
  (`round(sizePx × lineHeight) − sizePx`); use `shape: "block"` or a smaller `padY`;
- the preset's lines, plus plate padding and pop headroom, fit in the safe box above `bottomY`;
- `outline` needs a stroke wider than 0; any other key or a bad value is an error.

Checks `pnpm style:check` adds (it fails the style; there is no load-time warning):

- **Contrast:** every text colour that can sit on a plate or pill reaches 4.5 : 1 (WCAG relative
  luminance) against it: `color`, `highlightColor`, `emphasisColor` (if set) and karaoke
  `upcomingColor` on a box treatment's plate; `highlightColor` on a `box` or keyword `pill` and
  on a `marker` bar. With a `box` or `marker` highlight and an `emphasisColor`, `highlightColor`
  never sits on a plate (the spoken word has its own pill), so only the pill is checked.
  A see-through text colour (`#RRGGBBAA`) is first blended over the plate or pill, as it is drawn.
- **Caption font height:** each caption font (the base `font` and any preset's) must have an hhea
  ascender of at most **1.5 em** and hhea ascender + |descender| of at most **1.8 em**. The caption
  band that plan checks use to keep visuals clear assumes this bound (Anton is 1.18 + 0.33 = 1.51
  em, Noto Sans Bold 1.36). The descender alone is not bounded: the engine measures descent from
  the glyphs, well under hhea's. A taller font fails, with the font and its measured height
  named.

### Translation block (second caption line)

A bilingual plan (`captions.translation`) draws the translated text as a static second line under
the spoken words of each caption page. The look comes from an optional `translation` key, in the
base look or in a preset:

```json
"translation": { "sizePx": 62, "lineHeight": 1.2, "gapPx": 12, "maxLines": 2, "color": "#FFFFFF", "uppercase": false }
```

| Field        | Rule                                                                                                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sizePx`     | Required. At least 60 on the 1920 design height (a floor so it stays readable on a phone), at most 160.                                                                                  |
| `lineHeight` | Required. 0.8 to 2.5, a share of `sizePx`.                                                                                                                                               |
| `gapPx`      | Required. 0 to 240 px between the main caption and the second line. Design rule (not checked by the engine): with a `line` plate keep it at least `2 × padY`.                            |
| `color`      | Required. `#RRGGBB` or `#RRGGBBAA`.                                                                                                                                                      |
| `maxLines`   | Optional, 1 to 3 (whole number). Default 2.                                                                                                                                              |
| `uppercase`  | Optional, default `false`: a translation is never upper-cased unless the style asks.                                                                                                     |
| `font`       | Optional. `fonts/<file>` in the style folder, then the bundled fallbacks. Without it the caption font chain draws it (the style's caption font, then Noto Sans Bold, Devanagari, emoji). |

- **A preset block replaces the base block whole**, as `treatment` and `highlight` do: it is not
  merged field by field. A preset with no block uses the base block.
- **No block, no design.** There is no default second-line look: if the preset in use has none and
  the plan draws a translation (`show` is not `false`), `plan_edit` and `render` fail with
  `CAPTION_TRANSLATION_UNSUPPORTED`. `show: false` keeps the text for a subtitle file only.
- Unknown keys and out-of-range values are `CAPTIONS_INVALID`, naming the field.
- **It must fit when the style loads.** A base look or preset with a block fails
  `CAPTIONS_INVALID` at `bottomY` when its caption lines (with any plate or pop headroom) plus
  the translation block under them (gap and `maxLines` rows) do not fit in the safe box ending at
  `bottomY`, even for plans that never draw a translation.
- **Contrast:** `pnpm style:check` also checks the translation colour (base block or preset's)
  against the plate of a box treatment, at 4.5 : 1, like the other text colours. A translation is
  never drawn on a pill, so it is not paired with one.

**User tweaks.** The user may ask their agent for small changes on top of a preset, written to the
plan's `captions.tweaks` only when asked: `lines`, `sizePx` (from the canvas minimum, 77 on
1080 × 1920, to 160, and it must fit above `bottomY`), `bottomY` (inside the safe box with room
for the lines), `uppercase`, and `pop` (`scale` 1.05–1.20, `ms` 120–300, `spacing` `keep` or
`full`; only on `pop` presets, else `CAPTION_TWEAK_IGNORED`). Out of range is `CAPTION_TWEAK_INVALID`. Colours and fonts are
never tweakable. Face avoidance still wins over a `bottomY` tweak.

**Known limitation: words split mid-word.** A word wider than a line (a URL, a long compound)
first shrinks to 77 px, then wraps mid-word with `CAPTION_WORD_SPLIT`. That can add a line beyond
the preset's `max`. The render's own caption box covers the extra line, but the band `plan_edit`
uses to keep visuals clear may be smaller, so a visual can sit close to such a caption.

## Hook card

A hook card is a bold title over the first 2–4 seconds of a reel ("3 MISTAKES I MADE AS A NEW
RUNNER"). You design the looks, **hook presets**; the agent picks one by name and writes only the
words, a palette name, a position name and the spoken word where the card ends. Decision record:
[`0013-hook-card.md`](../decisions/0013-hook-card.md).

### Folder additions

```
styles/<id>/
  slots.schema.json      # + a "hook" object slot with "x-reelsmith": { "binder": "hook" }
  hooks.json             # your presets: files, palettes, positions, limits
  hooks/<preset>.json    # one Lottie per preset, e.g. hooks/pills.json
  fonts/                 # OFL fonts, shared with captions
```

### One Lottie per preset

- Canvas **1080 × 1920, 30 fps**, Bodymovin or Glaxnimate export. Keep text as **text layers**
  (not converted to shapes). No images, no expressions, no LottieFiles marketplace content.
- **Text layers** `slot:line-1`, `slot:line-2`, `slot:line-3`: point text, centre-aligned,
  centred at x 540, designed for the 3-line case with a fixed line step (`lineStepPx` in
  `hooks.json`). The engine breaks the text into 1–3 balanced lines, fills them and leaves unused
  lines empty, then moves the block so 1 or 2 lines stay centred on the chosen position.
- **Designed size** at least 96 px. The engine may shrink all lines together to fit, never below
  77 px (4% of the height), and never grows them.
- **Width:** the widest line, plates and glow included, fits in x 130–950 (820 px).
- **Plate layers** (if the look has plates): `box:line-1` … `box:line-3` (one plate per line) or
  `box:block` (one plate behind the whole block). Each is **one rectangle shape**, centred on its
  text. The engine changes **only the rectangle's size** so the plate hugs the text; it keeps
  your padding and corner radius. State the padding (left/right, top/bottom) and radius in your
  README. The sizing rule (settled in the Skottie spike, `packages/render/src/domain/lottie-box.ts`):
  - Draw each plate around the **placeholder text** of its line layer at the designed size.
    Padding = designed rectangle width − placeholder width; the new width is the real line's
    width plus that padding (`box:block`: the widest line and the widest placeholder).
  - Lines are fitted to 820 px **less the widest padding**, so a plate that hugs its line stays
    inside x 130–950 too. Keep the padding modest (about 40 px a side).
  - Keep plate layers and their groups **unscaled (100%)**, so rectangle units are design
    pixels.
  - A keyframed size (a plate that grows in) is scaled proportionally: every keyframe's width
    is multiplied by new width ÷ the widest keyframe's width (the settled plate).
  - Plates of unused lines are hidden with layer opacity 0. A `box:block` drawn for all
    `maxLines` lines loses one line step (`lineStepPx`) of height from its bottom edge for each
    unused line, and its rectangle centre moves up by half of that, so it stays centred on the
    lines used.
- **Colour layers** `color:<name>` (e.g. `color:plate`, `color:text`, `color:accent`) on fills or
  Fill effects. The engine writes the chosen palette's colours into them.
- **Markers** `hook.in` (entrance, about 250–500 ms), `hook.hold` (0 frames = a still; must be a
  clean still frame), `hook.out` (exit, about 150–300 ms), in order, not overlapping.
  - **Frame 0 of the reel shows the settled card** (the end of `hook.in`), because the first frame
    is often the thumbnail. Make that frame look finished.
  - The `out` must look fine if cut at any frame (the reel may end during it).
  - A type-on look must finish inside `hook.in` and work for any text length (range selector by
    percent).
- No random shake, no stock zooms. Holds currently freeze.

### `hooks.json`

All sizes are design pixels on 1080 × 1920.

```json
{
  "defaultPreset": "pills",
  "presets": {
    "pills": {
      "label": "Pills",
      "description": "White pill behind each line, black text",
      "file": "hooks/pills.json",
      "maxLines": 3,
      "maxChars": 60,
      "lineStepPx": 132,
      "defaultMs": 3000,
      "minMs": 1500,
      "maxMs": 5000,
      "captionsDuringHook": "hide",
      "positions": { "upper": 520, "middle": 860, "top": 330 },
      "defaultPalette": "white",
      "palettes": {
        "white": { "plate": "#FFFFFF", "text": "#111111" },
        "lime": { "plate": "#C6FF00", "text": "#111111" }
      }
    }
  }
}
```

| Field                         | Rule                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `defaultPreset`               | Required. One of the `presets` keys. Used when the plan names no preset, or after a style swap to an unknown preset.                |
| `presets`                     | Required, at least one. Ids are 1–40 of `a-z`, `0-9` and `-`.                                                                       |
| `label`, `description`        | `label` required; `description` one line for agents: when to pick it.                                                               |
| `file`                        | Required. `hooks/<preset>.json` in this style folder.                                                                               |
| `maxLines`, `maxChars`        | At most 3 lines and 60 characters (the v1 limits).                                                                                  |
| `lineStepPx`                  | The distance between line baselines in your template.                                                                               |
| `defaultMs`, `minMs`, `maxMs` | How long the card stays. v1 values: 3000, 1500, 5000.                                                                               |
| `captionsDuringHook`          | `"hide"` (the default for v1) or `"show"`. The plan may override it per reel.                                                       |
| `positions`                   | Named y values of the **block's centre**, in order of preference. `auto` tries them in this order.                                  |
| `defaultPalette`, `palettes`  | Each palette maps every `color:<name>` in the preset to an opaque `#RRGGBB`. 2–4 palettes; text vs plate contrast at least 4.5 : 1. |

### Placement convention

`positions` are the y of the text block's **visual centre**. Point text draws its baseline at the
layer's position, so the engine reads the designed block centre from your template as the
midpoint of the `slot:line-1` and `slot:line-<maxLines>` baselines on the settled card (the
`hook.hold` frame, so lines that slide in count where they stop), minus half the letters'
ascent (the font's `ascent` in the Lottie font list, as a share of the designed size; the whole
size when it is missing):

    designedCentre = (baseline of line 1 + baseline of the last line) / 2 − ascent / 2

Example (the stand-in pills): baselines 863 and 1127, Anton ascent 75 % of 96 px = 72 px, so the
designed centre is 995 − 36 = 959, the centre of the middle plate. The engine moves the whole
card so this centre lands on the chosen position, plus `(maxLines − lines) × lineStepPx / 2`
for a 1- or 2-line card (unused lines are the last ones), then keeps the block inside the safe
box. So design plates and glows centred on their text, and the block centre is where you would
measure it by eye. The move is the same on every canvas: positions are design pixels, scaled
with the design into each canvas's safe box.

A mistake in `hooks.json` is `HOOKS_INVALID`; a preset file missing its line layers or markers is
`TEMPLATE_SLOT_MISSING` or `TEMPLATE_INVALID`; a missing font is `FONT_MISSING`.

### How the engine uses it

- The card starts at 0 ms, holds until the spoken word the agent picked (or `defaultMs`), kept
  between `minMs` and `maxMs`, then plays `hook.out`.
- It is drawn **in front of the speaker**, under the captions:
  `footage → featured cues → speaker cut-out → visuals → hook → captions`. Captions are hidden
  while the hook shows unless the plan keeps them; when they show, the hook stays above them.
- `auto` position picks the first named position clear of the face (and of the captions when
  they show), always inside the safe box.
- The hook wins the first seconds: a split screen or featured cue planned inside the hook time
  starts after it, with a warning to the agent.

### Fonts and text

- **Fonts:** OFL only, the `.ttf` in `fonts/` with its `OFL.txt`. Latin is enough: Devanagari
  text switches the whole hook to the bundled Noto Sans Devanagari.
- **No emoji in v1:** the Lottie player has no font fallback, so emoji are rejected
  (`HOOK_TEXT_UNSUPPORTED`). Right-to-left text is rejected too (`HOOK_RTL_UNSUPPORTED`).
- Upper-casing comes from your text layer's caps setting; the engine measures text as drawn.
- **Test strings** for every preset: `WAIT`, `3 MISTAKES I MADE AS A NEW RUNNER`,
  `Why nobody tells you this about sleep`, `Donaudampfschifffahrt`, `Ye galti mat karna`,
  `ये गलती मत करना`.
- **Previews:** a still of each preset at hold with 1, 2 and 3 lines, on a bright and a dark
  frame, at 9:16 and 16:9, plus a short MP4.

## B-roll (broll.json)

B-roll is the user's own pictures and clips shown over the speaker. The agent only picks a
layout, a time window and a transition name; you design the motion and looks in
`styles/<id>/broll.json`. The engine interpolates your numbers; you never write animation code.
Decision record: [`0014-broll.md`](../decisions/0014-broll.md). A style without `broll.json` uses
a neutral built-in look (`none` and a 200 ms `fade`).

| Field               | Meaning                                                                                                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defaultTransition` | Which key of `transitions` is used when the plan names none.                                                                                                                                                                                                        |
| `transitions.<id>`  | `label`, `durationMs`, `minMs`, `easing` `[x1,y1,x2,y2]` (x1, x2 from 0 to 1), `from`/`to` motion, `sound`, `leadMs`, `gainDb`.                                                                                                                                     |
| `from` / `to`       | `opacity` (0–1), `xPct`, `yPct` (percent of the frame), `scale` (at least 0.01). Missing keys mean "no change" (opacity 1, offsets 0, scale 1). An easing y outside 0..1 overshoots position and scale; the engine keeps opacity in 0..1 and scale at 0.01 or more. |
| `sound`             | An id from the encode SFX index, or `none`. `leadMs` plays it that much before the motion starts (default 0); `gainDb` is its level (default -8).                                                                                                                   |
| `card`              | `boxes` per canvas in design px (`9:16` is required), `radiusPx`, `frame` `{ color, widthPx }`, `dimOpacity` (how much the speaker is dimmed).                                                                                                                      |
| `overlay`           | `widthPx`, `heightPx`, `marginPx`, `radiusPx`, `align` (`left` or `right`).                                                                                                                                                                                         |
| `fit`               | `blurPx` and `darken` for the blurred backdrop behind a `fit` picture.                                                                                                                                                                                              |
| `guide`             | One line for agents.                                                                                                                                                                                                                                                |
| `note`              | Free text for humans; ignored.                                                                                                                                                                                                                                      |

What the engine does:

- The **entry** plays `from` to `to` over `durationMs`. The **exit is a mirror of the entry**:
  the same motion played backwards, so you design one transition, not two.
- When a B-roll is shorter than entry plus exit, both shrink in proportion, but never below `minMs`.
- Unknown keys and bad values fail with `BROLL_STYLE_INVALID` and the field path.

Mural's `broll.json` is an engineering stand-in until the motion designer replaces it.

## Example: Layercut

Full-screen kinetic type cards and heavy motion-blur zoom transitions. Two slots: `cards` and
`transitions`. Only the `properties` part is shown; wrap it as in Billboard.

```json
"properties": {
  "cards": {
    "type": "array",
    "maxItems": 4,
    "items": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "anchor", "lines"],
      "properties": {
        "id": { "type": "string", "pattern": "^[a-z0-9-]{1,40}$" },
        "anchor": { "$ref": "#/$defs/anchor" },
        "lines": {
          "type": "array",
          "minItems": 1,
          "maxItems": 3,
          "items": { "type": "string", "minLength": 1, "maxLength": 40 }
        }
      }
    }
  },
  "transitions": {
    "type": "array",
    "items": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "atWord"],
      "properties": {
        "id": { "type": "string", "pattern": "^[a-z0-9-]{1,40}$" },
        "atWord": { "type": "integer", "minimum": 0, "description": "Zoom lands on this word." }
      }
    }
  }
}
```

`#/$defs/anchor` is the same anchor object as in Billboard, placed under `$defs`. Text layers
would be `slot:card-line-1` to `slot:card-line-3`. Item counts are suggestions.

## Safe zones (9:16)

Instagram, TikTok and YouTube draw buttons and captions over the edges of the video.

- No text in the **bottom 20%** (y below 1536 px) or the **right 12%** (x beyond 950 px).
- Text at least **4% of frame height** tall (about 77 px at 1920) so it reads on a phone.
- The speaker's head usually sits in the upper middle; Billboard words go behind it on purpose.

## Definition of done for a style

From the brief; a style ships only when all are true:

- Designer-authored template exported to Lottie and checked into `styles/<id>/`.
- Slot schema documented (which words, colours, timings the AI may fill).
- Renders identically on Mac and Windows on the golden clip suite.
- Works in all five canvases (9:16, 16:9, 1:1, 4:5, 4:3). Phase 1 renders 9:16 only.
- Reviewer sign-off against the reference sample, watched at full speed on a phone.

## Open questions

- How the template adapts to the other four canvases (one Lottie per canvas, or one that the
  engine scales and re-anchors).
- Whether `color:` slots are filled by the AI or only by the user's brand settings.
- In/hold/out markers, the `x-reelsmith` annotation and `captions.json` above are engineering
  proposals; confirm or change them before Billboard v0.
