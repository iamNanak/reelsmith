# Mural v0 (engineering stand-in; parity codename Billboard)

**ENGINEERING STAND-IN, to be replaced by a designer.**

> **ENGINEERING STAND-IN.** `template.json` was not made by a motion designer. Engineering
> generated it under a recorded, temporary exception from the Phase 1 lead (decision 0009), so the
> Phase 1 gate can be rehearsed. A designer's export replaces it before any public release. Treat
> its motion and glow as placeholders, not as the reference look.

## What it looks like

For each phrase the agent picks, one huge **lime word** (`#C6FF3D`, Anton, upper case) glows in
the upper middle of the frame. The engine draws the speaker cut-out over it, so the word sits
**behind the speaker's head**. Below the speaker, bold white word-by-word captions light up the
spoken word in yellow.

Layer order (engine): footage → this template's word → speaker cut-out → captions.

## Slots

| Slot       | Binder          | What the agent fills                                         |
| ---------- | --------------- | ------------------------------------------------------------ |
| `featured` | `anchored-text` | 1–12 entries `{ id, anchor: { startWord, endWord }, text? }` |

- Show one word or a short phrase. The shown text is the spoken word(s) with edge punctuation
  removed, or `text`. Either way it is at most 16 characters, and it stays on one line (point
  text never wraps).
- `fitWidthPx: 820` is the safe box width (x 130–950). Any word wider than that, about 8 letters
  or more, shrinks to fit. `minSizePx: 77` is the contract floor. At 77 px, real 16-character
  phrases measure about 520–680 px, so they fit. Only artificial text, such as 16 × "M", would
  stay too wide; it is drawn at 77 px with a `CUE_TEXT_OVERFLOW` warning. Text fit measures
  upper-cased text (`ca: 1`), the same way Skottie draws it.

## Template layers

| Layer name                       | What it is                                                                                                                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slot:hero` (4 layers)           | The same word four times: a sharp top layer, a Gaussian-blur glow (50), a wide glow (110), and a soft black shadow (blur 14, 70 %) that keeps the word readable on bright backgrounds. All four are filled and fitted together. |
| `color:accent` (Fill effect)     | The lime on the three lime `slot:hero` layers, `#C6FF3D`. The shadow layer has no Fill. The engine fills no `color:` slots yet, so it stays lime.                                                                               |
| `featured-group` (precomp layer) | Carries the in/out motion. It is never changed.                                                                                                                                                                                 |

Designed at 1080 × 1920, 30 fps. The word's baseline is at y 620. At full size (280 px) the word
covers y ≈ 375–620, so the top of a typical head overlaps its lower part.

## Markers and motion

| Marker          | Frames (30 fps) | Motion                                                                                                  |
| --------------- | --------------- | ------------------------------------------------------------------------------------------------------- |
| `featured.in`   | 0–11 (367 ms)   | Scales 85 → 100 % with ease-out, fades in within 233 ms, rises 36 px. The glow switches on as it lands. |
| `featured.hold` | 11, 0 frames    | Freezes on frame 11 (no loop, see "Known limits").                                                      |
| `featured.out`  | 12–20 (267 ms)  | Fades to 0 with ease-in and scales up to 105 %.                                                         |

A hard cut at any point in `out` just removes a slightly bigger, partly faded word. Nothing pops
back.

## Captions (`captions.json`)

Anton 88 px, upper case, line height 1.15. White text with a `#FFE14D` highlight on the spoken
word, a 5 px `#111111` stroke, and the bottom at y 1480. Devanagari and emoji fall back to the
bundled Noto fonts.

## Fonts and licences

| File                      | Source                                                                        | Version       | Licence                       |
| ------------------------- | ----------------------------------------------------------------------------- | ------------- | ----------------------------- |
| `fonts/Anton-Regular.ttf` | `google/fonts` `ofl/anton`, commit `cee74d7ca45d66d5c1878c828645c862f2788d2d` | Version 2.116 | SIL OFL 1.1 (`fonts/OFL.txt`) |

SHA-256 of the TTF: `a4ba3a92350ebb031da0cb47630ac49eb265082ca1bc0450442f4a83ab947cab`. It is the
same file as render's bundled `library/anton`.
A Devanagari featured word is drawn with the bundled Noto Sans Devanagari Bold, because the
Lottie player has no font fallback of its own.

## Preview

There is no `preview.mp4` here. The only good preview clip (talking-head-01) is CC-BY-SA-4.0,
which is not on the project's list of allowed bundled licences. The lead decided to keep the
preview out of the repo.

## Known limits

- **Stand-in motion.** A designer should own the timing, easing and glow.
- **Hold is frozen.** The engine holds only while the anchored words are spoken (often under
  0.5 s), and `out` always starts from its own first frame. A looping "breathing" hold would
  visibly jump at the start of `out`, so v0 freezes.
- **No context line.** `anchored-text` fills one text layer per cue. Small context words above
  the big word need a new binder in render, so v0 shows only the featured word.
- **Placement depends on the clip.** The word sits at y ≈ 375–620. A speaker framed very high or
  very low covers more or less of it. A wide head can hide a short word almost completely.
- **Contrast.** Lime on bright green or yellow backgrounds reads weakly. The glow helps on dark
  scenes, much less on bright ones.
- **Safe zone.** Fitted text stays within x 130–950. The glow and the 105 % scale-up in `out`
  reach a little past that, by about 20 px each side, while the word is fading.
- **Devanagari featured words** are drawn in Noto Sans Devanagari Bold, not Anton, so they look
  rounder and less condensed than Latin words. They need render at or after `6482a3c`. Before
  that commit they drew as tofu boxes.
- Only the 9:16 canvas was checked by eye.
