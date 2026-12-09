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

Base look: Anton 88 px, upper case, line height 1.15. White text with a `#FFE14D` highlight on the
spoken word, a 5 px `#111111` stroke, and the bottom at y 1480. Devanagari and emoji fall back to
the bundled Noto fonts.

> **ENGINEERING STAND-IN caption presets.** Like the template (decision 0009), the presets below
> were set up by engineering so agents and the engine have real looks to work with (decision 0011).
> The team's own caption designs replace them before any public release; keep `classic` as the
> default so old plans keep rendering the same.

| Preset              | Lines    | Behind the text                 | Highlight                                                              |
| ------------------- | -------- | ------------------------------- | ---------------------------------------------------------------------- |
| `classic` (default) | 2 × 18   | Soft shadow, 5 px stroke        | Spoken word yellow. No overrides: exactly Mural's look before presets. |
| `karaoke-box`       | 1 × 18   | Yellow `#FFE14D` plate per line | Karaoke: said words `#111111`, spoken `#B3122E`, upcoming `#6B5A10`.   |
| `word-pop`          | One word | Strong shadow, stroke; 120 px   | Pop 1.15× over 180 ms, spoken word yellow.                             |
| `reveal`            | 2 × 18   | Outline (stroke, no shadow)     | Words appear as they are said; spoken word yellow.                     |
| `keyword`           | 1 × 22   | Soft shadow, stroke             | No tracking; emphasis words dark `#111111` on a yellow `#FFE14D` pill. |

Notes:

- `karaoke-box` uses a darker red (`#B3122E`) than the design spec's example (`#D7263D`): the spec's
  red is 3.8 : 1 on the yellow plate, below the 4.5 : 1 `style:check` rule. Every text colour on a
  plate or pill here reaches at least 5.2 : 1.
- `word-pop` uses one word per page: a pop on full lines would be capped by the gaps between
  words, so it would barely show.
- `keyword` needs emphasis words in the plan (`captions.emphasis`); without them nothing is
  highlighted and `plan_edit` warns `CAPTION_KEYWORD_NO_EMPHASIS`.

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

## Planning guide (`GUIDE.md`)

`GUIDE.md` tells agents how to plan a Mural reel: the five beats of a reel, which word to feature
in each, how to cut around them, and how to check the render with `look`. The MCP server sends it
with `list_assets`, `analyze` (page 1), `story` and the `edit_reel` prompt, and the server
instructions make it mandatory. Keep it written for agents; team notes belong here.

## Notes for the team

**Brief for the designer replacing the stand-in** (decision 0009):

- _Purpose:_ the Mural template for a 45–60 s talking-head reel. One word per beat, behind the
  speaker's head, readable at phone size and as a thumbnail.
- _References:_ the Billboard look in `docs/research/style-catalogue.md`; the Mural spec in the same
  file (masked rise 220 ms, still hold, sink 140 ms, no side fly-ins, no blinking).
- _Constraints:_ Lottie (Bodymovin or Glaxnimate), 1080 × 1920, 30 fps; the same layer names
  (`slot:hero`, `color:accent`, `featured-group`) and markers (`featured.in`, `featured.hold`,
  `featured.out`); OFL fonts only.
- _Acceptance tests:_ fitted text stays inside x 130–950, including glow and scale during `out`;
  the word is fully still during `hold`; `out` starts cleanly from the held frame, with no jump;
  readable on a bright green or yellow background and on a dark one; looks right on all five
  canvases (today only 9:16 is checked by eye); the hook frame reads as a thumbnail at 1:1 and
  at grid size.
- _Avoid:_ random shake, stock zooms, motion that implies the hold loops.

**Engine follow-ups this guide wants:**

- **Lead-in line (`leadin[]`):** a small line above the big word ("YOUR PROMPTS DON'T SUCK" over
  `REFERENCE`). The hook, stakes and contrarian beats need it. Needs a new binder in render.
- **Colour slots:** let the engine fill `color:accent` so an agent can switch colour on a bright
  background instead of dropping the cue.
- **Solid and outline alternation** for consecutive cues, from the catalogue spec.
- **Contrast warning:** a render-time check of the word colour against the footage behind it, so
  agents don't have to spot it in stills.
- **Placement check:** a warning when the head covers most of a cue word, measured from the face
  track.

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
