# @reelsmith/viz

Data visuals for reels: counters, bars, lines, rings, before/after, steps, timelines and maps,
plus B-roll graphics (key words, short lists, process diagrams, comparisons and receipt cards).
The agent fills a `VizSpec` (template id, word anchor, layout, `data`); viz computes layout and
motion with D3 and hands render a **display list** per frame. Viz never draws pixels, and render
depends on viz, never the other way round (decision 0007).

## Public API

| Export                           | What it does                                                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `visualFrame(request)`           | One frame of one visual as a `DisplayList`. Pure; never throws                                                                                                                               |
| `visualActiveRange(timing)`      | Output ms during which a visual draws anything (skip frames cheaply)                                                                                                                         |
| `validateVisual(visual, opt)`    | Typed `PlanIssue`s for the agent: template, layout, slot data, readability                                                                                                                   |
| `listTemplates()`                | Every template: `id`, `summary`, `layouts`, zod `slots`, an `example` `data`                                                                                                                 |
| `findVisualMoments(words)`       | Candidate spans in a transcript, with word indexes and a suggested template                                                                                                                  |
| `formatForSpeech(n, unit)`       | Numbers as they are read: `3.2M`, `$2,000`, `68%`                                                                                                                                            |
| `safeBox(size)`                  | The part of a frame visuals may use                                                                                                                                                          |
| `pickEmojiPops(words, opts)`     | Emoji pops on emotional and key words (curated English/Hinglish table), ≥ 5 s apart; overrides win                                                                                           |
| `emojiPopFrame(request)`         | One frame of an emoji pop: overshoot in, hold, fade; above the captions, off the face, or `noRoom`                                                                                           |
| `emojiAssetManifest()`           | The Noto Emoji PNG pack (googlefonts/noto-emoji, Apache-2.0) for the asset store                                                                                                             |
| `glyphSlot`, `parseGlyph`        | Zod slot for `glyph` (`icon:<lucide-name>` or `emoji:<char or hex>`; add `.optional()` at the use site) and its parser                                                                       |
| `glyphItems(glyph, opts)`        | `DisplayItem`s for a glyph in `{ box, color, opacity? }`: Lucide strokes or an emoji image ref                                                                                               |
| `pictureSlot`, `pictureItems`    | Zod slot for an item `image` (absolute .png/.jpg/.webp path, `icon:<name>` or `emoji:<…>`) and its `DisplayItem`s: a file draws whole in the box (`fit: 'contain'`), a glyph as `glyphItems` |
| `findIcons(query)`               | Closest Lucide icons (with tags) and emoji for plain words; behind the `find_icon` tool                                                                                                      |
| `entranceSlot`, `ENTRANCE_NAMES` | Zod slot and names for `data.entrance` (fade, rise, pop, bounce, slide-up, slide-left, draw-on, count-up, type)                                                                              |
| Types                            | `DisplayList`, `DisplayItem`, `DisplayColor`, `VizTheme`, `VisualFrameRequest` …                                                                                                             |

### `visualFrame` request

```ts
interface VisualFrameRequest {
  visual: VizSpec; // or a Visual from EditPlan.visuals
  theme: VizTheme; // { id, colors?, fonts?: { display?, body? } }; fonts default to Inter 800/600
  size: CanvasSize; // canvasSize(canvas) from @reelsmith/schema
  atMs: number; // output ms from the start of the reel
  window: TimeRange; // resolveAnchor(timeline, visual.anchor), output ms
  words?: TimelineWord[]; // timeline.words inside the anchor: values settle on the stressed one
  exitByMs?: number; // the next visual's window.startMs: this one is gone by then
}
```

An unknown template, a layout the template does not support, data that fails the slot schema or
a time outside the active range all give `{ items: [] }`. Call `validateVisual` to see why.

## Display list

Painted in order. All coordinates are output-canvas pixels for `request.size`.

| Item    | Fields                                                                                                                                                                                                                                                     |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rect`  | `x, y, width, height, fill, radius?`, `gradient?: { from, to, angleDeg }` (two-colour fill across the rect)                                                                                                                                                |
| `path`  | `d` (SVG path data), `fill?`, `stroke?: { color, widthPx, cap? }`, `trim?: { start, end }` (0–1 of length)                                                                                                                                                 |
| `text`  | `text` (one line), `x, y` (y is the TOP of the line box), `font: { family, weight, sizePx }`, `align`                                                                                                                                                      |
| `image` | `ref` (from the visual's data), `x, y, width, height`, `cover?: { zoom, x, y }` (fill the box with a crop; x/y 0–1 place it), `radius?` (rounded corners), `fit?: 'contain'` (draw the whole picture inside the box, centred, never stretched, alpha kept) |

Every item may carry `opacity` (0–1, multiplied into the paint alpha) and `transform`
(`{ scale, originX, originY, dx?, dy? }`: scale about the origin, then move by `dx, dy`; missing
means drawn where its fields place it). Colours are theme tokens
(`accent`, `neutral`, `text`, `background`), resolved by render from the reel style, or literal
`#rrggbbaa`. `text` is horizontally anchored at `x` by `align` (`left`, `center`, `right`).
Full-screen visuals start with a full-canvas `background` rect; lower-plate visuals with a
rounded plate; behind-speaker visuals with nothing (render draws them under the speaker cut-out).

## Design rules (built in)

- **Motion**: the visual enters `LEAD_MS` (200) before its first word over `ENTRY_MS` (400, ease-out
  cubic) with a small rise; data values (counts, bar lengths, line draw) ease out and land at the
  end of the stressed word (the emphasised word, else the first word with a digit, else the last);
  the visual holds `HOLD_MS` (800) after its last word and fades out over `EXIT_MS` (300), ending
  by `exitByMs`. Nothing overshoots, bounces or wiggles unless a named `pop` or `bounce` entrance is chosen
  (below).
- **Readability**: no text under 4% of the frame height (77 px at 9:16); labels go 30% larger on
  wide frames. At most 5 bars, 6 steps or milestones, 5 places, 4 list items, 5 process nodes, 4 chat messages. Numbers are rounded for speech.
- **Safe area**: a 9:16 frame keeps clear of the bottom 20% and right 12% (captions and app
  buttons), and 8% top / 6% left; 4:5 and 1:1 and the wide canvases use smaller margins that scale
  with the frame. Lower-plate uses the bottom 42% of the safe box, behind-speaker the top 62%.
- **One point per visual**: one item is drawn in `accent` (`highlight: true`, else a sensible
  default per template); everything else is `neutral` or `text`.

## Entrances, actions and motion families

**Where they apply.** `data.entrance` works on every template (`defineTemplate` splits `entrance` off before the
template's slot check; a split never plays it, since visual-frame skips entrances on splits, and the plan check warns `ENTRANCE_ON_SPLIT`). `data.actions` is accepted by the templates whose slot schema includes
`actionsSlot`: `comparison-bars`, `short-list`, `steps-list`, `build-up-table` and `versus`.

**Entrances.** A visual names how it arrives with `data.entrance`: `fade`, `rise`, `pop`,
`bounce`, `slide-up`, `slide-left`, `draw-on`, `count-up` or `type`. Each lasts 300-500 ms
(shorter on a short visual) and is built from item `transform` and `opacity`. Only `pop` (back-out,
peak scale <= 1.12) and `bounce` (<= 3 bounces, settled by 600 ms) overshoot; values (bars,
counts, rings, fills) never do. `type` types text by whole grapheme clusters from a fixed start
edge; text with digits is never typed (numbers count), it fades. A full-bleed photo or video is
never moved or scaled by an entrance; it fades like the backdrop. With no entrance and no family
the old rise and fade is untouched.

**Actions.** A visual's `data` will carry optional `actions: [{ atWord, do, target?, text? }]` (at
most 12; `data.steps` stays the steps-list's own list of strings). `atWord` is a transcript word
index; `do` is `reveal`, `focus`, `win`, `lose`, `pill` or `title`; `target` names the part it
acts on. Each action fires when its word is spoken. `validateVisual` reports two errors:
`ACTION_OUTSIDE_ANCHOR` and `ACTIONS_OUT_OF_ORDER`. `ACTION_TARGET_UNKNOWN` is checked only when
target names are given (templates supply them in Phase 2). Two warnings need the cuts, so only the
MCP plan check (`visual-step-issues.ts`) reports them: `ACTION_WORD_CUT` (the word was cut, so the
action fires on the next kept word inside the anchor, or never) and `ACTIONS_TOO_CLOSE`.

**Motion family.** A style sets one reel-wide family in its slots, `motion.family`: `pop` (the
`pop` entrance), `slide` (`slide-up`) or `type` (`type`). Render passes it as `family` on
`VisualFrameRequest`. A visual's own `data.entrance` wins; an unknown family is a plan error;
unset means today's motion.

## Templates

| id                | Layouts                                                                | Data                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stat-counter`    | full-screen, lower-plate, behind-speaker, top-card                     | `value, unit?, label, from?`                                                                                                                                                                                                                                                                                                                                                                                                              |
| `comparison-bars` | full-screen, behind-speaker, split, face-circle                        | `title?, unit?, items[2–5]{label, value, highlight?, image?}, actions?` (targets: item labels): bars grow from "?" on their words                                                                                                                                                                                                                                                                                                         |
| `line-reveal`     | full-screen, behind-speaker                                            | `title?, unit?, points[2–24]{x, y}`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `progress-ring`   | full-screen, lower-plate, behind-speaker, top-card                     | `value, max? (100), label`                                                                                                                                                                                                                                                                                                                                                                                                                |
| `quote-card`      | full-screen, behind-speaker, split, face-circle                        | `quote` (≤ 160), `author?`: a pull quote that lights up word by word under a big quote mark                                                                                                                                                                                                                                                                                                                                               |
| `bar-race`        | full-screen, behind-speaker, split, face-circle                        | `title?, unit?, items[2–8]{label, highlight?}, frames[2–10]{label, values[]}`: bars grow and overtake each other frame by frame                                                                                                                                                                                                                                                                                                           |
| `countdown`       | full-screen, lower-plate, behind-speaker, split, face-circle, top-card | `from` (1–60 s), `label?`, `end?` (default GO): a ring empties as the seconds count down, then the end word                                                                                                                                                                                                                                                                                                                               |
| `poll`            | full-screen, behind-speaker, split, face-circle                        | `question, options[2–4]{label, percent, highlight?}, votes?`: options fill to their share, the winner lights up                                                                                                                                                                                                                                                                                                                           |
| `hype-meter`      | full-screen, lower-plate, behind-speaker, split, face-circle, top-card | `label` (≤ 24), `value` (0–100): a meter that fills to a level with a warm gradient                                                                                                                                                                                                                                                                                                                                                       |
| `social-proof`    | full-screen, behind-speaker, split, face-circle                        | `kind`: comment `{handle, text (≤ 120), avatar?}`, followers `{from, to, label?, milestone?}` or likes `{count, label?}` (floating hearts)                                                                                                                                                                                                                                                                                                |
| `search-bar`      | full-screen, behind-speaker, split, face-circle                        | `query` (≤ 60), `suggestions?` (≤ 3): a plain search box types the query, suggestions drop in                                                                                                                                                                                                                                                                                                                                             |
| `device-frame`    | full-screen, split, face-circle                                        | `device` (browser, phone), `media` (image or video path), `startMs?`, `url?`, `scroll?` (0–1, images), `click?{x, y}`: a screenshot or recording in a clean frame                                                                                                                                                                                                                                                                         |
| `before-after`    | full-screen, lower-plate, behind-speaker, top-card                     | `title?, unit?, before/after{label, value? , image?}`                                                                                                                                                                                                                                                                                                                                                                                     |
| `steps-list`      | full-screen, behind-speaker, split, face-circle                        | `title?, steps[2–6], actions?` (targets: `"1"`..`"6"`)                                                                                                                                                                                                                                                                                                                                                                                    |
| `timeline`        | full-screen, behind-speaker                                            | `title?, items[2–6]{date, label, highlight?}`                                                                                                                                                                                                                                                                                                                                                                                             |
| `map-highlight`   | full-screen, behind-speaker                                            | `title?, places[1–5]{name, highlight?, lon?, lat?}, route?`                                                                                                                                                                                                                                                                                                                                                                               |
| `photo`           | full-screen, split                                                     | `image` (a .jpg/.png/.webp path), `caption?`, `move?` (push-in, pull-out, pan-left, pan-right): picture B-roll, full-bleed, slow Ken Burns                                                                                                                                                                                                                                                                                                |
| `video`           | full-screen, split                                                     | `video` (a .mp4/.mov/.m4v path), `startMs?`, `caption?`: muted video B-roll, full-bleed, played from `startMs` (image item with `frameMs`)                                                                                                                                                                                                                                                                                                |
| `key-word`        | lower-plate, behind-speaker, split, full-screen, face-circle, top-card | `word` (≤ 24), `sub?` (≤ 48): one spoken key word, big in accent, landing on the stressed word                                                                                                                                                                                                                                                                                                                                            |
| `short-list`      | lower-plate, behind-speaker, split, full-screen, face-circle, top-card | `title?, items[2–4]` (each a string ≤ 28 or `{text, image?}`), `actions?` (targets: `"1"`..`"4"`): bullets building in one by one, newest in accent                                                                                                                                                                                                                                                                                       |
| `process-flow`    | full-screen, split, behind-speaker, face-circle                        | `title?, nodes[2–5]{label (≤ 24), highlight?}`: boxes joined by arrows that draw on; a column on tall frames, a row on wide                                                                                                                                                                                                                                                                                                               |
| `versus`          | full-screen, split, face-circle                                        | `title?, left/right{label (≤ 24), value? (≤ 12), points?[≤ 3] (≤ 32), image?}, highlight? (left, right; default right), actions?` (targets: `"left"`, `"right"`): stacked on tall frames, side by side on wide                                                                                                                                                                                                                            |
| `build-up-table`  | full-screen, behind-speaker, lower-plate, split, face-circle, top-card | `title?, columns[2–3] (≤ 14), rows[2–5]{label (≤ 16), cells[one per column] (≤ 10, "" empty)}, actions?`: cells wait as "?" and fill in on their words (accent outline and pop); targets `"r.c"` (1-based); labels stack over cells on narrow frames; lower plate ≤ 2 rows                                                                                                                                                                |
| `receipt-card`    | full-screen, split, face-circle                                        | `kind` (post, headline, chat), `source` (≤ 30), `author?`, `text` (post, headline; ≤ 200), `messages[1–4]{author?, text}` (chat), `date?`, `excerpt?` (post, headline; ≤ 200, word for word from the page), `url` (one line): our own plain card for a real public post, headline or chat; with an excerpt it reads source · date, headline, then the quote beside a rule, and the words the speaker reads get a marker that follows them |
| `math-stage`      | full-screen, behind-speaker, split                                     | `lines[2–4]` (one idea a line, the result last; each line enters on its first spoken word; full-screen is dark type on white, the result marked yellow)                                                                                                                                                                                                                                                                                   |
| `source-card`     | full-screen, split                                                     | `image` (screenshot path), `quotes[1–3]{text (≤ 240), atWord?, boxes?[1–6]{x, y, width, height} (0–1)}`, `source?` (≤ 40), `page?` (light, dark): a saved web page that slowly zooms to the quote and marks it as it is spoken (underline on dark pages); plan_edit adds `imageSize`                                                                                                                                                      |
| `scene`           | full-screen, split                                                     | `title?`, `pieces[1–6]{id?, kind (icon, emoji, text, number, arrow, line), value, atWord?, entrance?, place (a cell of the 3×3 grid or `{nextTo, side?}`), from/to (arrow, line)}`: a small diagram built piece by piece on spoken words; the newest piece is the accent, arrows and lines draw on                                                                                                                                        |

Each template lives in `src/templates/<id>/` and registers itself; see
`.claude/skills/add-visual-template/SKILL.md` to add one.

**Pictures.** `versus` (left/right), `comparison-bars` (item) and `short-list` (object items) take an
`image` (`pictureSlot`). With no room the pictures are dropped, the frame is laid out as without
them and `PICTURES_DROPPED` warns (hint: use full-screen, or fewer or shorter items). The floor is
2 x `minTextPx` for `versus` and 1.4 x `minTextPx` for `comparison-bars` rows; `short-list` drops
its pictures when the pictured list would overflow a frame that fits without them. In `comparison-bars` the
pictures take their own left column and every row shifts by the same amount.

**Anchor checks.** A template may set `anchorChecks(data, anchor)`; `validateVisual` calls it with
the visual's word anchor, for rules that need the words (`scene`: `PIECE_OUTSIDE_ANCHOR`). Without
it nothing changes.

## Proof frames

Until render paints display lists, `test/proof` rasterises each template's settled frame to SVG
(placeholder footage, safe area outlined in red). The `stat-counter` is also drawn once per motion
family (`FAMILY_PROOF_CASES`), mid-entrance and settled:

```sh
VIZ_PROOF_DIR=packages/viz/test/proof/out pnpm vitest run --project unit packages/viz/test/proof
```

## Dependencies

d3-scale, d3-shape, d3-interpolate, d3-geo (ISC), d3-ease (BSD-3-Clause), topojson-client (ISC),
world-atlas 110m countries (ISC; Natural Earth data, public domain).
