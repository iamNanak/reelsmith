# Hook pack brief: Golden hook cards

**For:** the motion designer. **Sign-off:** the Phase 1 lead. **Status:** not started; the style
folder `styles/_drafts/golden/` is scaffolded and waits for your Lottie files.

A hook card is the title over the first 2–4 seconds of a reel ("3 mistakes I made as a new
runner"). This brief asks for **ten hook designs** for Golden, the editorial, warm style in
`docs/research/style-catalogue.md` (section 3, "Golden"):

- **Seven fit today's hook contract.** Their `hooks.json` entries already exist; you add one
  Lottie per design in `styles/_drafts/golden/hooks/`, plus the style's `template.json` (the featured
  serif word, see `styles/_drafts/golden/README.md`).
- **Three need engine work first** (hero, cutaway, montage). Design them on paper so the engine
  work has a target; the proposals are at the end.

Read first: "Hook card" in [`slot-contract.md`](slot-contract.md) (the rules every file must
meet), [decision 0013](../decisions/0013-hook-card.md), and `styles/mural/hooks/` (two
engineering stand-ins that load and render today; use them to check the plumbing, not as a look).

The looks below are kinds of title card that short-form editors commonly offer (serif title,
halo, ribbon, card, montage, cutaway, hero). Make them ours: no competitor's assets, fonts,
motion files or exact layouts, and nothing from a template marketplace.

## Rules for every design

| Topic     | Rule                                                                                                                                                                                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| File      | `styles/_drafts/golden/hooks/<id>.json`, Lottie 1080 × 1920, 30 fps, Bodymovin or Glaxnimate. No images, no expressions.                                                                                                                                     |
| Fonts     | Only the two in `styles/_drafts/golden/fonts/`: `InstrumentSerif-Regular` and `DMSans-Bold` (the Lottie `fName` must equal the file name without `.ttf`). Text stays as text layers.                                                                         |
| Lines     | `slot:line-1` … `slot:line-<maxLines>`, point text, centre-justified, centred at x 540, one line step apart (`lineStepPx`). Several layers may share a line name (a sharp copy and a blurred shade copy); the engine fills them all.                         |
| One style | **All lines share line 1's font, size, caps and tracking.** The engine breaks and measures every line with `slot:line-1`'s style, so designs differ per line only in colour or decoration. (Per-line sizes are proposal A.)                                  |
| Size      | Designed at the size below (at least 96 px). The engine shrinks all lines together to fit, never below 77 px, and never grows them.                                                                                                                          |
| Width     | Text, plates and glow inside x 130–950. Lines are fitted to 820 px less the widest `box:` padding; a blur reaching past its box is not counted, so keep every blur radius inside its box's padding.                                                          |
| Plates    | `box:line-1..3` (one per line) or `box:block` (one per card): one rectangle each, unscaled, centred on its text; the engine changes only the rectangle's size. Grow-in motion animates **size only** (from the centre); position keyframes are not rescaled. |
| Colours   | `color:<name>` on shape fills or Fill effects (a Fill effect also recolours a stroke). Palettes below are opaque; put transparency in layer opacity.                                                                                                         |
| Markers   | `hook.in` 250–500 ms, `hook.hold` 0 frames (a clean still), `hook.out` 150–300 ms, in order. **Frame 0 of the reel shows the end of `hook.in`**, so that frame must look finished (it is often the thumbnail). `out` must look fine cut at any frame.        |
| Motion    | Golden's rule: fades and gentle drifts, nothing faster than 200 ms, no side fly-ins, no random shake, no stock zooms, no looping holds (holds freeze).                                                                                                       |
| Placement | `positions` (block centre y): `upper` 520, `middle` 860, `top` 330; `auto` tries them in that order, clear of the face. The engine centres 1- and 2-line cards for you.                                                                                      |
| Length    | 3000 ms by default, 1500–5000 ms; captions hidden while the card shows.                                                                                                                                                                                      |
| Text      | Agents write the words as they should read (mixed case unless the design sets caps), at most `maxChars`, no emoji; `\n` forces a break.                                                                                                                      |

Widths below were measured in the real fonts for the contract's test strings. "Fit" is the
width a line may use (820 less the widest plate padding).

## The seven designs for today's contract

### 1. Serif title (`serif-title`, the default)

- **Look:** large Instrument Serif lines in mixed case, centred, over a soft dark shade that
  hugs each line, like a film title on a warm frame. Calm, editorial, works for any topic.
- **Type:** Instrument Serif 120 px, no caps, tracking 0, `lineStepPx` 130, up to 3 lines, 60
  characters.
- **Layers:** `slot:line-1..3` twice each: the sharp text (`color:text`) and a blurred copy
  under it (`color:shade`, Gaussian blur 18, 65% opacity). No plates, so fit = 820 px; keep the
  shade's blur within 40 px of the text.
- **Motion:** in 400 ms: lines fade in and drift down 24 px, line 1 first, 60 ms apart,
  ease-out. Hold still. Out 250 ms: everything fades and drifts down 12 px, ease-in.
- **Palettes:** `cream` (default) text `#FBF6EE` on shade `#120D08` (18.0 : 1); `gold` text
  `#E8B45A` on `#120D08` (10.2 : 1); `paper` text `#120D08` on shade `#FBF6EE` (18.0 : 1, for
  bright footage).
- **Measured at 120 px:** "3 mistakes I made / as a new runner" 722 / 651 px (fits on 2 lines);
  the 60-character 3-line test 744 / 813 / 740 px (fits); "Donaudampfschifffahrt" 979 px
  (shrinks to about 100 px).

### 2. Halo (`halo`)

- **Look:** one or two short serif lines with a warm light blooming behind them, as if lit from
  behind. For one striking claim or question.
- **Type:** Instrument Serif 132 px, no caps, `lineStepPx` 142, up to 2 lines, 32 characters.
- **Layers:** `slot:line-1..2` twice each (sharp `color:text`; a tight dark shade copy,
  `color:shade`, blur 14, 70%) and a `box:block` bloom: a fully rounded rectangle, padding 60 px
  a side and 50 px top and bottom, `color:glow`, Gaussian blur at most 50, 60% opacity. Fit =
  700 px.
- **Motion:** in 450 ms: the bloom grows from 70% to 100% of its size and fades in; the text
  fades in from 100 ms and drifts down 16 px. Hold still. Out 250 ms: text and bloom fade, the
  bloom shrinks to 90%.
- **Palettes** (text `#FBF6EE` on shade `#120D08`, 18.0 : 1 in each): `gold` (default, glow
  `#E8B45A`), `rose` (glow `#E89A8A`), `sage` (glow `#A8C3A0`).
- **Measured at 132 px:** "3 mistakes I made / as a new runner" 795 / 716 px (shrinks to about
  116 px); "WAIT" 230 px.

### 3. Ribbon (`ribbon`)

- **Look:** bold DM Sans capitals on a gold ribbon behind each line, square-ish corners. For
  tips, lists and how-tos that must read fast.
- **Type:** DM Sans Bold 96 px, all caps (`ca: 1`), `lineStepPx` 130, up to 3 lines, 40
  characters.
- **Layers:** `slot:line-1..3` (`color:text`); `box:line-1..3` rectangles, radius 6, padding
  32 px left and right and 24 px around the 68 px capitals (plate height 116), `color:plate`.
  Fit = 756 px.
- **Motion:** in 350 ms: each ribbon grows from its centre to full width (size keyframes only),
  70 ms apart; its text fades in as it opens. Hold still. Out 200 ms: ribbons and text fade
  together (no reverse wipe, so any cut frame looks fine).
- **Palettes:** `gold` (default) plate `#E8B45A`, text `#120D08` (10.2 : 1); `cream` plate
  `#FBF6EE`, text `#120D08` (18.0 : 1); `ink` plate `#120D08`, text `#E8B45A` (10.2 : 1).
- **Measured at 96 px:** "3 MISTAKES I MADE / AS A NEW RUNNER" 892 / 868 px, so it takes 3
  lines; "WHY NOBODY / TELLS YOU THIS / ABOUT SLEEP" 656 / 728 / 633 px.

### 4. Paper card (`card`)

- **Look:** serif lines on one warm paper card with a soft drop shadow. For stories and
  personal moments; reads on busy footage.
- **Type:** Instrument Serif 112 px, no caps, `lineStepPx` 124, up to 3 lines, 60 characters.
- **Layers:** `slot:line-1..3` (`color:text`); `box:block` card, radius 18, padding 52 px a
  side and 40 px beyond the outer lines, `color:plate`, with a Drop Shadow effect (black, 30%,
  distance 8, blur 24) inside the padding. Fit = 716 px.
- **Motion:** in 400 ms: the card fades in and drifts down 20 px; the text follows 100 ms later.
  Hold still. Out 250 ms: card and text fade. (Do not scale the card: plates stay at 100%.)
- **Palettes:** `paper` (default) plate `#FBF6EE`, text `#120D08` (18.0 : 1); `rose` plate
  `#E89A8A`, text `#120D08` (8.7 : 1); `night` plate `#120D08`, text `#FBF6EE` (18.0 : 1).
- **Measured at 112 px:** "3 mistakes I made / as a new runner" 674 / 607 px (fits); the
  60-character test 695 / 758 / 691 px (shrinks to about 106 px).

### 5. Underline (`underline`)

- **Look:** bold DM Sans capitals with a gold rule drawn under each line. For bold claims and
  numbers.
- **Type:** DM Sans Bold 96 px, all caps, `lineStepPx` 136, up to 3 lines, 36 characters.
- **Layers:** `slot:line-1..3` twice each (sharp `color:text`; shade copy `color:shade`, blur
  14, 60%); `box:line-1..3` rules: rectangles 8 px tall, 14 px below the baseline, padding 0
  (they span the text exactly), radius 4, `color:accent`. Fit = 820 px.
- **Motion:** in 400 ms: text fades in over 200 ms; each rule grows from its centre to full
  width over 300 ms, starting at 100 ms, 60 ms apart. Hold still. Out 200 ms: all fade.
- **Palettes** (text `#FBF6EE` on shade `#120D08`, 18.0 : 1): `gold` (default, rule `#E8B45A`),
  `rose` (rule `#E89A8A`).
- **Measured at 96 px:** as Ribbon: most 30-plus-character hooks take 3 lines.

### 6. Pull quote (`pull-quote`)

- **Look:** serif lines under a large gold opening quote mark centred above them. When the hook
  is something someone said.
- **Type:** Instrument Serif 112 px, no caps, `lineStepPx` 122, up to 3 lines, 60 characters.
- **Layers:** `slot:line-1..3` twice each (text and shade copy as in Serif title); the quote
  mark as a **shape** (outlined from Instrument Serif "“" at about 260 px, `color:accent`),
  centred at x 540 and 40 px above line 1's capitals. The engine moves the whole card, so the
  mark stays above line 1 for 1 and 2 lines too. Fit = 820 px.
- **Motion:** in 450 ms: the mark fades in and drops 30 px over 300 ms; the lines fade in from
  120 ms and drift down 16 px. Hold still. Out 250 ms: all fade.
- **Palettes** (text `#FBF6EE` on shade `#120D08`, 18.0 : 1): `gold` (default, mark `#E8B45A`),
  `sage` (mark `#A8C3A0`).
- **Measured at 112 px:** as Paper card; check that the mark stays below y 130 when `top`
  (330) holds 3 lines.

### 7. Frame (`frame`)

- **Look:** spaced serif capitals inside a thin gold frame. For titles, chapters and
  announcements.
- **Type:** Instrument Serif 96 px, all caps, tracking +60 (`tr` 60), `lineStepPx` 116, up to 3
  lines, 40 characters.
- **Layers:** `slot:line-1..3` twice each (text and shade copy); `box:block` frame: a rectangle
  with no fill and a 3 px stroke, radius 0, padding 56 px a side and 44 px beyond the outer
  lines, recoloured by a Fill effect (`color:accent`). Fit = 708 px.
- **Motion:** in 450 ms: the frame draws on with Trim Paths from the top centre (350 ms) while
  the text fades in from 150 ms. Hold still. Out 200 ms: frame and text fade together.
- **Palettes** (text `#FBF6EE` on shade `#120D08`, 18.0 : 1): `gold` (default, frame
  `#E8B45A`), `rose` (frame `#E89A8A`).
- **Measured at 96 px, tracked:** "3 MISTAKES I MADE / AS A NEW RUNNER" about 744 / 714 px, so
  3 lines at 708.

`palette: "captions"` swaps the caption highlight (Golden's captions: gold `#E8B45A`) into the
preset's `accent`, else its `plate`. It works on Ribbon, Paper card, Underline, Pull quote and
Frame; Serif title and Halo have neither, so the engine refuses it there
(`HOOK_PALETTE_UNKNOWN`).

## Three designs that need engine work first

### 8. Hero (`hero`, needs proposal A)

One huge serif word or number (Instrument Serif about 360 px, "3") over a small DM Sans Bold
capital line ("MISTAKES I MADE AS A NEW RUNNER", about 64 px, tracked). The size contrast is the
look. Today every line is measured in line 1's style, so the small line would be measured at
360 px and the whole card would shrink to the floor.

### 9. Cutaway (`cutaway`, needs proposal B)

The reel opens on a full-frame warm colour card (the speaker hidden) with the title centred; at
`out` the card slides or wipes away to reveal the speaker. Today a card is moved to its
position, fitted inside the safe box and treated as a plate, so a full-bleed backdrop is not
possible, and `auto` placement would try to avoid a face that is not visible.

### 10. Montage (`montage`, needs proposal C)

Three or four stills from the reel itself flick behind the title (about 200 ms each) and the
last one holds under it: a preview of what is coming. Hook Lotties may not contain images
today, and nothing fills an image from the footage.

## Acceptance

- `pnpm style:check golden` prints no `fail` line, and its preview stills look right.
- Stills of each preset at hold with 1, 2 and 3 lines, on a bright and a dark frame, at 9:16 and
  16:9, plus a short MP4 (the contract's preview list); the hook frame reads as a 1:1 thumbnail.
- The contract's test strings, including `Donaudampfschifffahrt` (shrinks) and
  `ये गलती मत करना` (falls back to Noto Sans Devanagari).
- On all five canvases nothing is drawn in the bottom 20% or the right 12%, and nothing is cut
  off.
- `out` cut at every frame looks fine; `hold` is perfectly still.

## Proposals for the lead (engine and contract)

None of these changes `packages/schema`: the hook slot's shape belongs to each style's
`slots.schema.json` (decision 0013). Each needs render work and a contract update.

- **A. Per-line styles (`hero`).** Let a preset mark lines as different roles, e.g.
  `"lineRoles": ["hero", "line"]` in `hooks.json`; the engine measures and fits each line with
  its own layer's font and size, and the agent separates them with `\n` (or a new optional
  `hook.kicker` field in the style's schema filling `slot:kicker`).
- **B. Backdrop layers (`cutaway`).** Layers named `bg:<name>` are pinned to the canvas, scaled
  to cover it on every aspect ratio, not moved with the card and not counted as plates;
  `"backdrop": true` in `hooks.json` makes `auto` use the first position without the face check.
- **C. Footage stills (`montage`).** Image assets named `image:frame-1..4` in the hook Lottie,
  filled at load time with frames the engine grabs from the reel at word indexes the agent
  picks (`hook.frames: [12, 40, 77]` in the style's schema). The contract's "no images" rule
  would allow these named slots only.
