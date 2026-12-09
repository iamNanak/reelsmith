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
  "text behind the speaker") and the word-by-word captions in separate passes:
  `background → big text (your slots) → speaker cut-out → captions → graphics`.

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

**Treatments** (`treatment.kind`):

| Kind      | Behind the text                                                                                                                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none`    | Nothing (the stroke still draws, if any).                                                                                                                                                               |
| `soft`    | Today's soft shadow, plus the stroke.                                                                                                                                                                   |
| `strong`  | A heavier fixed shadow, plus the stroke.                                                                                                                                                                |
| `outline` | The stroke and no shadow. Needs a `stroke` with `widthPx` above 0.                                                                                                                                      |
| `box`     | An opaque rounded plate: `{ kind: "box", shape: "line" \| "block", color: "#RRGGBB", radiusPx, padX, padY }` (px, 0 or more). `line` is one plate per line, `block` one per page. No stroke on a plate. |

**Highlights** (`highlight.kind`). In every kind except `keyword`, emphasis words use
`emphasisColor ?? highlightColor`.

| Kind      | Fields                                                                             | What it does                                                                                                                                                                                                                                                                          |
| --------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none`    |                                                                                    | No spoken-word tracking.                                                                                                                                                                                                                                                              |
| `colour`  |                                                                                    | The spoken word in `highlightColor` (the classic look).                                                                                                                                                                                                                               |
| `box`     | `color: "#RRGGBB"`                                                                 | An opaque pill in `color` behind the spoken word; its text in `highlightColor`.                                                                                                                                                                                                       |
| `karaoke` | `upcomingColor: "#RRGGBB"`                                                         | On each page: words already said in `color`, the spoken word in `highlightColor`, words still to come in `upcomingColor`. Each page starts over.                                                                                                                                      |
| `pop`     | `scale` 1.05–1.20, `ms` 120–300, optional `spacing` `"keep"` (default) or `"full"` | The spoken word in `highlightColor`, scaled up and back by a fixed engine curve, timed from the first frame that shows it. Cut short at a page end. `keep`: growth capped so a quarter of the word gap stays clear. `full`: words are spaced for the full peak, so lines wrap sooner. |
| `reveal`  |                                                                                    | Words appear as they are said, each already in its final place (nothing reflows); the spoken one in `highlightColor`. Plates are full size from the first word.                                                                                                                       |
| `keyword` | `style: "colour"`, or `style: "pill"` + `color: "#RRGGBB"`                         | No spoken-word tracking. The plan's emphasis words (`captions.emphasis`) get the highlight for the whole page: text in `highlightColor`, on a pill in `color` for `pill`. Without emphasis words the plan gets `CAPTION_KEYWORD_NO_EMPHASIS`.                                         |

Checks when the style loads (`CAPTIONS_INVALID`, naming the preset and field):

- plate, pill and `upcomingColor` colours are opaque `#RRGGBB`;
- `line` plates must not overlap the next line: `padY × 2` stays under the gap between lines
  (`round(sizePx × lineHeight) − sizePx`); use `shape: "block"` or a smaller `padY`;
- the preset's lines, plus plate padding and pop headroom, fit in the safe box above `bottomY`;
- `outline` needs a stroke wider than 0; any other key or a bad value is an error.

Checks `pnpm style:check` adds (it fails the style; there is no load-time warning):

- **Contrast:** every text colour that can sit on a plate or pill reaches 4.5 : 1 (WCAG relative
  luminance) against it: `color`, `highlightColor`, `emphasisColor` (if set) and karaoke
  `upcomingColor` on a box treatment's plate; `highlightColor` on a `box` or keyword `pill`.
  A see-through text colour (`#RRGGBBAA`) is first blended over the plate or pill, as it is drawn.
- **Caption font height:** each caption font (the base `font` and any preset's) must have an hhea
  ascender of at most **1.5 em** and hhea ascender + |descender| of at most **1.8 em**. The caption
  band that plan checks use to keep visuals clear assumes this bound (Anton is 1.18 + 0.33 = 1.51
  em, Noto Sans Bold 1.36). The descender alone is not bounded: the engine measures descent from
  the glyphs, well under hhea's. A taller font fails, with the font and its measured height
  named.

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
