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

| Slot       | Binder          | What the agent fills                                                                      |
| ---------- | --------------- | ----------------------------------------------------------------------------------------- |
| `featured` | `anchored-text` | 1–12 entries `{ id, anchor: { startWord, endWord }, text? }`                              |
| `hook`     | `hook`          | Optional. `{ text, preset?, palette?, position?, untilWord?, captions? }` (decision 0013) |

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
spoken word, a 5 px `#111111` stroke, and the bottom at y 1468. Devanagari and emoji fall back to
the bundled Noto fonts. The default preset's caption band ends at y 1497, clear of the TikTok,
Reels and Shorts bottom UI (`CAPTIONS_UNDER_APP_UI`). Presets with taller lines or plates keep
the same `bottomY` and may still warn: the band check bounds any font's descent and pop, and
raising them by that bound would put their captions over the speaker's mouth.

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

Style-pack presets (engineering stand-ins too, made with the engine caption kinds of the
style-pack work; same rule: the team's designs replace them before a public release):

| Preset         | Font, lines                   | Behind the text                           | Highlight                                                                                                                      |
| -------------- | ----------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `word-cut`     | Anton 128, one word           | Strong shadow, stroke                     | Pop `slam` 1.2× over 160 ms: the word lands big and settles.                                                                   |
| `marker-sweep` | Anton 88, 2 × 18              | Soft shadow, stroke                       | Marker: a `#FFE14D` bar sweeps behind the spoken word in 220 ms; its text turns `#111111`.                                     |
| `karaoke-fill` | Montserrat Black 84, 2 × 16   | Soft shadow, stroke                       | Fill: said words cyan `#3DF2FF`, the spoken word fills while said; emphasis `#FFE14D`.                                         |
| `soft-build`   | Poppins Bold 80, 2 × 24, Aa   | Strong shadow, 3 px stroke                | Build: words fade and rise 22 px in 320 ms as said; emphasis `#FFE14D`.                                                        |
| `handwritten`  | Caveat Bold 108, 2 × 22, Aa   | Strong shadow, 3 px stroke                | Colour (spoken yellow); every word tilted up to 2° and nudged up to 4 px.                                                      |
| `minimal`      | Inter SemiBold 78, 2 × 26, Aa | Soft shadow, no stroke                    | Colour: the rest at 70 % white, the spoken and emphasis words full white.                                                      |
| `small-plain`  | Poppins Bold 78, 1 × 16, Aa   | Dark pill (`#111111`) per line, no stroke | Colour: the spoken word in yellow; two or three words at a time so the visuals lead.                                           |
| `bold-stack`   | Montserrat Black 128, 2 × 9   | Strong shadow, stroke                     | Colour (spoken yellow); emphasis words 1.25× bigger.                                                                           |
| `neon`         | Poppins Bold 86, 2 × 22, Aa   | Glow `#FF2E97`, blur 22, no stroke        | Colour: text `#FFF0F8`, the spoken word cyan `#8CF6FF`.                                                                        |
| `word-boxes`   | Montserrat Black 80, 2 × 18   | `#111111` box per word (pad 7 × 8, r 12)  | Box: the spoken word's box `#FFE14D`, its text `#111111`; emphasis text `#FFE14D`.                                             |
| `gradient`     | Anton 88, 2 × 18              | Strong shadow, stroke                     | Colour (spoken yellow); emphasis words filled `#FF4FB3` → `#FFB13B`.                                                           |
| `blur-in`      | Poppins Bold 80, 2 × 24, Aa   | Strong shadow, 3 px stroke                | Build with blur: words fade in, rise 16 px and sharpen from a 12 px blur on the shared caption-word timing (220 ms at normal). |
| `highlighter`  | Poppins Bold 80, 2 × 20, Aa   | Strong shadow, 3 px stroke                | Shape: a `#FFE14D` highlighter swipe grows across each emphasis word in 300 ms; its text turns `#111111`.                      |
| `tape`         | Poppins Bold 80, 2 × 20, Aa   | Strong shadow, 3 px stroke                | Shape: a `#F0E4C8` strip of tape fades in and grows behind each emphasis word in 260 ms; its text turns `#222222`.             |
| `brush`        | Poppins Bold 80, 2 × 20, Aa   | Strong shadow, 3 px stroke                | Shape: a `#D42A25` brush stroke sweeps across each emphasis word in 320 ms; its text turns white.                              |

Aa: sentence case (not upper-cased). `word-boxes` has its own second-line block (white on a dark
plate, gap 18 px, at least 2 × its `padY` 8). `bold-stack`, `gradient`, `highlighter`, `tape` and
`brush`, like `keyword`, need `captions.emphasis`. The opt-in stills test
(`packages/render/test/mural-preset-stills.test.ts`, run with `RENDER_STILLS_DIR`) passes for every
preset on every canvas except 9:16 for the strong-shadow, two-line presets (`keyword`,
`highlighter`, `tape`, `brush`), where the shadow's soft edge reaches a few px into the 12 % side
margin (a known follow-up).

Second line (`translation` block, a stand-in like the presets): every preset draws it. Base block
(`classic`, `word-pop`, `reveal`, `keyword`): 62 px, line height 1.2, 12 px gap, up to 2 lines,
white, mixed case (not upper-cased), drawn in Anton (the caption font; Devanagari and emoji fall
back to the bundled Noto fonts). `karaoke-box` has its own block: dark `#111111` on the yellow
plate (gap 14 px, at least 2 × the plate's `padY` 6).

Notes:

- `karaoke-box` uses a darker red (`#B3122E`) than the test fixture's `#D7263D`, which is 3.8 : 1
  on the yellow plate, below the 4.5 : 1 `style:check` rule. Every text colour on a plate or pill
  here reaches at least 5.2 : 1.
- `word-pop` uses one word per page: a pop on full lines would be capped by the gaps between
  words, so it would barely show.
- `keyword` needs emphasis words in the plan (`captions.emphasis`); without them nothing is
  highlighted and `plan_edit` warns `CAPTION_KEYWORD_NO_EMPHASIS`.

## Hook presets (`hooks.json`, `hooks/`)

> **ENGINEERING STAND-IN hook presets.** Like the template (decision 0009), engineering made
> these by hand (generated JSON, no animation tool) under decision 0013's answer 1, so agents and
> the engine have real hook cards to work with. They are labelled "(stand-in)" in `hooks.json`.
> The motion designer's presets (hook card plan, section 9) **must replace them before any public
> release**. They are the project's own work, under the repository's licence, and use only
> Mural's OFL Anton font.

| Preset            | Look                                                                                  | Palettes (`color:` names)                                     |
| ----------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `pills` (default) | A fully rounded plate behind each line (`box:line-1..3`), dark text                   | `white` (default), `lime`, `ink` (`plate`, `text`)            |
| `box`             | One box behind the whole block (`box:block`), line 1 in an accent colour, rest `text` | `ink` (default), `paper`, `night` (`plate`, `text`, `accent`) |

Both presets share:

- Canvas 1080 × 1920, 30 fps. Text layers `slot:line-1..3`: point text, centre-justified, x 540,
  Anton 96 px, upper case through the caps setting (`ca: 1`), placeholder `HOOK LINE`
  (356 px wide at 96 px). Line centres y 828 / 960 / 1092 (`lineStepPx` 132), so the designed
  3-line block is centred on y 960; baselines are 42 px below each centre (half Anton's cap
  height), so capitals sit in the middle of their plate.
- Text colour through a `color:text` (or `color:accent`) Fill effect; plate colour through a
  `color:plate` shape fill. No strokes, glow, images or expressions.
- Markers: `hook.in` frames 0–9 (300 ms: fade in and rise 24 px, ease-out), `hook.hold` at
  frame 9 (0 frames, a still), `hook.out` frames 30–36 (200 ms: fade out, ease-in). A cut at any
  frame of `out` just removes a partly faded card.
- Positions (block centre y, designer order): `upper` 520, `middle` 860, `top` 330. Length 3000 ms
  default, 1500–5000 ms. Captions hidden during the hook by default.

Plates (sized by the engine to the text; see "Hook card" in `docs/styles/slot-contract.md`):

| Preset  | Plate                                 | Padding left/right | Padding top/bottom                   | Corner radius |
| ------- | ------------------------------------- | ------------------ | ------------------------------------ | ------------- |
| `pills` | 436 × 116 per line (16 px between)    | 40 px              | 17 px around the 82 px capitals      | 58 (full)     |
| `box`   | 452 × 436 for 3 lines (one line: 172) | 48 px              | 28 px beyond the outer lines' 116 px | 20            |

Contrast (WCAG 2.2, text or accent against the plate; `style:check` asks for 4.5 : 1):

| Preset  | Palette | Plate     | Text / accent         | Contrast            |
| ------- | ------- | --------- | --------------------- | ------------------- |
| `pills` | `white` | `#FFFFFF` | `#111111`             | 18.9 : 1            |
| `pills` | `lime`  | `#C6FF3D` | `#111111`             | 16.0 : 1            |
| `pills` | `ink`   | `#111111` | `#FFFFFF`             | 18.9 : 1            |
| `box`   | `ink`   | `#111111` | `#FFFFFF` / `#C6FF3D` | 18.9 : 1 / 16.0 : 1 |
| `box`   | `paper` | `#FFFFFF` | `#111111` / `#B3122E` | 18.9 : 1 / 6.9 : 1  |
| `box`   | `night` | `#1B1F3B` | `#FFFFFF` / `#FFE14D` | 16.1 : 1 / 12.4 : 1 |

`palette: "captions"` swaps the caption highlight into the default palette's `accent` (`box`) or
`plate` (`pills`). With `classic`, `word-pop` and `reveal` (`#FFE14D`) that is 14.5 : 1 on both
presets. With `karaoke-box` (`#B3122E`, 2.7 : 1) or `keyword` (`#111111`, 1 : 1) it is
unreadable, so the guide tells agents not to combine them; the same goes for `marker-sweep` and
`word-boxes` (`#111111`) and for `soft-build`, `blur-in` and `minimal` (white).

Known limits of the stand-ins:

- The engine fits each line's **text** to 820 px, not text plus plate. A line close to 820 px
  gets a plate up to 40 px (`pills`) or 48 px (`box`) wider on each side than the safe box
  (x 130–950). Typical hooks break into shorter lines; an engine follow-up should subtract the
  plate padding from the fit width.
- Only 9:16 was checked by eye, on a plain gradient, with the test strings `WAIT`,
  `3 MISTAKES I MADE AS A NEW RUNNER` and `Why nobody tells you this about sleep` (1, 2 and 2
  lines; 3 lines checked with forced breaks).

## Fonts and licences

| File                      | Source                                                                        | Version       | Licence                       |
| ------------------------- | ----------------------------------------------------------------------------- | ------------- | ----------------------------- |
| `fonts/Anton-Regular.ttf` | `google/fonts` `ofl/anton`, commit `cee74d7ca45d66d5c1878c828645c862f2788d2d` | Version 2.116 | SIL OFL 1.1 (`fonts/OFL.txt`) |

SHA-256 of the TTF: `a4ba3a92350ebb031da0cb47630ac49eb265082ca1bc0450442f4a83ab947cab`. It is the
same file as render's bundled `library/anton`.

Caption preset fonts, each the exact file render's font library (`packages/render/assets/fonts/
library/index.json`) pins, checked against its SHA-256:

| File                         | Source (as pinned in the library index)                                                | Licence                                  |
| ---------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------- |
| `fonts/Montserrat-Black.ttf` | `google/fonts` `ofl/montserrat`, commit `160c7fe8`; bundled `library/montserrat`       | SIL OFL 1.1 (`fonts/OFL-Montserrat.txt`) |
| `fonts/Poppins-Bold.ttf`     | `google/fonts` `ofl/poppins`, commit `4662aa00`; bundled `library/poppins`             | SIL OFL 1.1 (`fonts/OFL-Poppins.txt`)    |
| `fonts/Inter-SemiBold.ttf`   | `rsms/inter` release v4.1; bundled `library/inter`                                     | SIL OFL 1.1 (`fonts/OFL-Inter.txt`)      |
| `fonts/Caveat-Bold.ttf`      | `googlefonts/caveat`, commit `fc2a58c4`; installed with `install_assets` `font:caveat` | SIL OFL 1.1 (`fonts/OFL-Caveat.txt`)     |

SHA-256: Montserrat-Black `da0b09317f1ceffb9767876579b15dc4dc9f75784e678404aa80632b6771207d`, Poppins-Bold
`983676516167748b74de6f4771fb384c664fd913acb8b471122ecacf5da5ea6c`, Inter-SemiBold
`78a843fade9d4612a5567302fb595b56976eb5fcebf4fea5a5912d638bafcde3`, Caveat-Bold
`29e5cf4177d79af56c256c24f687fd6a74c3d04c3c4660ccca87b0a6d1fa3452`.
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
