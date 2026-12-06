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
  slots.schema.json          # what the AI may fill (JSON Schema)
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
- Keep the text layer's font, size and animation as you designed them; only the characters change.
  Design for the longest allowed text (see `maxLength` below) so it never overflows.
- Layers without these prefixes are never changed.

## Timing: words, not seconds

The AI does not write times. It points at transcript words by index, with an **anchor**:
`{ "startWord": 7, "endWord": 7 }` means "while word 7 is being spoken". The engine turns that
into the right moment in the final reel, after cuts. So your animation should have an **in**, a
**hold** that can stretch, and an **out**. Tell us in the README which frames are which (or use
Lottie markers named `in`, `hold`, `out` **(proposal)**).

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
- Whether in/hold/out are marked with Lottie markers or documented frame numbers.
