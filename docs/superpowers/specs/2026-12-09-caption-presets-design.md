# Caption presets (Wave 1, "caption choices"): design

Status: approved by Nanak (Phase 1 lead), 2026-12-09. Visual review page (CSS mock-ups):
`~/reelsmith-paused/caption-presets-design.html` (v2). Research behind it: `~/reelsmith-paused/jupitrr-research.md`, gap 3.

## Why

Reels from competitor editors feel varied mainly because captions come in many looks: how much text
shows, what sits behind it, how the spoken word stands out. Reelsmith today has exactly one caption look
per style (`styles/<id>/captions.json`, parsed by `packages/render/src/domain/caption-look.ts`):
2 lines × 18 graphemes, one colour highlight, a fixed soft shadow (`canvaskit-text.adapter.ts`
`makeBuilder`), an optional stroke. The agent can only pick emphasis words.

Goal: an agent writes `captions.preset: "karaoke-box"` and gets a designed, checked caption look; the user
can ask for small, bounded tweaks; old plans and old styles render byte-identically.

## Decisions (with the lead)

| Question           | Decision                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Who picks the look | **Designer presets.** Each style ships named presets in `captions.json`; the agent picks one by name and never writes colours or motion |
| Scope              | **One preset per reel**, no switching mid-reel                                                                                          |
| Pop                | **Both**: `pop` (scale bump) and `reveal` (words appear as spoken) are separate highlight kinds                                         |
| Outline, Keyword   | **Kept as their own options** (`treatment: outline`, `highlight: keyword`)                                                              |
| Mural              | **Stand-in presets now** (labelled as stand-ins, decision 0009 style); the team's own designs replace them                              |
| Limits             | Pop 1.05–1.20×, chars 8–28, max 2 lines; **the user can tweak within them** via `captions.tweaks`                                       |
| Bilingual line     | **Next step**, built on top of presets; out of scope here                                                                               |

### Approaches considered

1. **Designer presets picked by name (chosen).** Keeps "the agent decides, the engine draws"; every
   look is designed and checked; small agent surface.
2. Free mixing of axes in the plan. Most flexible, but agents would assemble ugly or unreadable
   combinations and every style would have to support every combination.
3. Per-segment switching. More variety, but more layout, band and cache complexity; rejected for v1.

Naming: the plan field is `captions.preset`, not "look" ("look" already means the colour grade,
`look.command.ts`, LUTs in `list_assets`, and the `look` frame-check tool).

## What a preset controls

| Axis        | Values                                                               | Meaning                                                                                                                                                                                                 |
| ----------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lines`     | `{ max: 1\|2, chars: 8–28 }` or `"word"`                             | Text on screen at once. `"word"` = one caption unit per page                                                                                                                                            |
| `treatment` | `none` · `soft` · `strong` · `outline` · `box`                       | Behind the text: nothing; today's soft shadow; a heavier fixed shadow; stroke and no shadow (needs `stroke.widthPx > 0`); an opaque rounded plate per line (`shape: line`) or per page (`shape: block`) |
| `highlight` | `none` · `colour` · `box` · `karaoke` · `pop` · `reveal` · `keyword` | See "Highlight behaviour"                                                                                                                                                                               |

A preset may override base fields: `font`, `sizePx`, `lineHeight`, `color`, `highlightColor`,
`emphasisColor`, `stroke`, `bottomY`, `uppercase`; plus `label` and `description` (shown to agents).

`stroke` is drawn with `none`, `soft`, `strong` and `outline`, never on `box` (keeps Mural identical; a
stroke on a plate is noise).

### Highlight behaviour

- **none**: no spoken-word tracking. Emphasis words use `emphasisColor ?? highlightColor` (true in every mode).
- **colour**: spoken unit in `highlightColor` (today).
- **box**: opaque pill in `highlight.color` behind the spoken unit, text in `highlightColor`.
- **karaoke**: on the current page, units before the spoken one in `color`, spoken in `highlightColor`,
  after it in `upcomingColor`. Each page restarts (no cross-page state).
- **pop**: spoken unit in `highlightColor`, scaled about its centre by a fixed engine curve: up to
  `scale` (1.05–1.20) at 35 % of the time, back to 1.0 at the end. `t` starts at the first frame that
  shows the word (`shownAtMs`, `caption-frame.ts`), so 24/29.97/30/60 fps get the same shape. Length is
  `min(ms, unit on-screen time)`; clipped at a page end. The popped word draws last.
  `spacing` (preset default, plan tweak wins; decision 0011): `keep` (also when absent) caps the
  growth so a quarter of the word gap stays clear; `full` gives every word room for the full peak in
  layout, so lines wrap sooner.
- **reveal**: units after the spoken one are not drawn; the spoken one is in `highlightColor`. Every
  unit keeps its final layout position from the page start (no reflow); plates are full size from the
  first unit.
- **keyword**: no spoken-word tracking; the plan's emphasis words get the full highlight look for the
  whole page: `style: "colour"` (text in `highlightColor`) or `style: "pill"` (+ pill `color`). A pill on
  an emphasis word split across lines draws one pill per piece.

## `captions.json` v2 (backward compatible)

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
    "classic": {
      "label": "Classic",
      "description": "Two lines, soft shadow, yellow spoken word",
      "lines": { "max": 2, "chars": 18 },
      "treatment": { "kind": "soft" },
      "highlight": { "kind": "colour" }
    },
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

Rules:

- **No `presets`** → one implicit preset `default` = exactly today (2 × 18, soft shadow + stroke if
  given, colour highlight). **No `captions.json`** → implicit `default` from `DEFAULT_CAPTION_DESIGN`.
- `defaultPreset` must name a key of `presets`; `presets` must not be empty; unknown keys are errors.
- Plate, pill and `upcomingColor` must be opaque `#RRGGBB` in v1.
- Line plates whose `padY` makes them overlap the next line → `CAPTIONS_INVALID` (use `shape: block`
  or a smaller `padY`). Plate padding and pop headroom must fit above `bottomY`.
- `outline` without a stroke of width > 0 → `CAPTIONS_INVALID`.
- Text vs plate or pill contrast < 4.5 : 1 fails `pnpm style:check` (no load-time warning channel exists).
  The test fixture style (`packages/render/test/fixtures/static-style/presets-fixture`) is test
  data and is not style-checked; it keeps `#D7263D` (3.8 : 1 on its yellow plate) because render
  tests count its pixels.
- Designer mistakes are `CAPTIONS_INVALID` errors, as today.

## User tweaks

The user may ask their agent for small changes on top of the preset; the agent writes them to
`captions.tweaks` only when asked. Colours and fonts are never tweakable.

| Tweak       | Limits                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------- |
| `lines`     | `"word"` or `{ max: 1–2, chars: 8–28 }`                                                                        |
| `sizePx`    | ≥ the minimum text size (`minTextPx`, 77 on 1080×1920, scaled per canvas), ≤ 160, and must fit above `bottomY` |
| `bottomY`   | inside the safe box with room for the lines                                                                    |
| `uppercase` | boolean                                                                                                        |
| `pop`       | `scale` 1.05–1.20, `ms` 120–300, `spacing` `"keep"` \| `"full"`; only for `pop` presets                        |

- All limits live in one constants module in `packages/render` (domain), shared by the preset parser
  and tweak validation.
- Out of range → error `CAPTION_TWEAK_INVALID` naming the allowed range.
- Not applicable to the preset (e.g. `pop` on karaoke) → warning `CAPTION_TWEAK_IGNORED`, tweak skipped.
- Face avoidance still wins over a `bottomY` tweak.
- Tweaks with no preset named apply to the style's default preset; tweaks survive a style swap and are
  re-checked against the new style.

## Plan, tools and agent side

- **Schema (lead, optional within v1):** in `packages/schema/src/domain/caption.ts`,
  `captions.preset?: Id` and `captions.tweaks?: CaptionTweaks`, both `.optional()` with **no default**
  (a default would change every existing planId via `canonicalJson`). Decision record
  `docs/decisions/0011-caption-presets.md`. Schema only checks shapes and the fixed ranges; style-dependent
  checks happen in render.
- **Validation** lives in `createValidateStyleSlots`
  (`packages/render/src/application/validate-style-slots.ts`), before the slot-shape early return, so
  both `plan_edit` and `render` use it:
  - unknown preset → `CAPTION_PRESET_UNKNOWN` (error) with did-you-mean (`schema/did-you-mean.ts`) and the list;
  - tweak checks as above;
  - keyword preset with no emphasis words → `CAPTION_KEYWORD_NO_EMPHASIS` (warning).
    `captionBox` with an unknown preset falls back to the default band (never throws).
- **Agents learn presets:** `StyleInfo` (`mcp/src/ports/catalog.port.ts`) gains
  `captionPresets: {id, label, description, isDefault}[]`; `list_assets` prints them per style.
- **Edit commands** (`packages/edit/src/domain/commands/caption.command.ts`), each undoable:
  `setCaptionPreset`, `setCaptionTweaks`, `clearCaptionTweaks`; MCP ops `set_caption_preset`,
  `set_caption_tweaks`, `clear_caption_tweaks` (`revise.tool.ts`, `revise-commands.ts`).
  `swapStyle` is unchanged: if the new style lacks the preset, `plan_edit` in the same revise returns
  `CAPTION_PRESET_UNKNOWN` with a hint.
- Mural's planning guide gets a short note on when to use which preset.
- **Clone:** non-goal (later: map `profile.captions` to the nearest preset).

## Engine changes (`packages/render`)

1. **Port:** `StyleFiles.captions` (`ports/style-source.port.ts`) becomes a preset set
   `{ defaultId, presets: Map<id, CaptionDesign> }`; update `render-job.ts` `prepare`,
   `style-caption-band.ts`, `style-registry.ts` `summary`, `fs-style-source.adapter.ts`.
2. **Parser:** `caption-look.ts` + new `caption-presets.ts` (+ limits constants): merge base + overrides
   - tweaks, validate as above.
3. **Line rule:** `buildCaptionPages(units, fits, rule)` (`caption-pages.ts`); `MAX_LINES`/18 become the
   default rule; `"word"` = one unit per page; pause (≥ 400 ms) and sentence breaks kept. Thread the rule
   through `render-setup.ts` `layoutCaptions`, `caption-band.ts`, `caption-placement.ts`
   (`captionBlockTop`, `keepCaptionsOffFace`) and `cue-anchors.ts`.
4. **Width budget:** layout width shrinks by `2·padX` for plates and by pop headroom
   (`captionLineFits`, `layoutCaptionPage`).
5. **Paint:** `caption-paint.ts` colour by highlight kind (karaoke and reveal use the unit's index in
   `page.lines.flat()`); paint gains `plates`, per-run `scale` and per-run `visible`; the paint box
   includes plate padding, pop headroom and strong-shadow extent regardless of highlight state, clamped
   to the frame (else `checkRegion` fails on 16:9 / 1:1).
6. **Drawing:** `canvaskit-text.adapter.ts`: `drawRRect` plates (as in
   `canvaskit-display-items.adapter.ts`) at fixed `fontPx·lineHeight` height, shadow preset
   `none|soft|strong`, outline without shadow, scaled run via save/scale/restore, popped run drawn last,
   hidden runs skipped but still laid out.
7. **Cache:** `CaptionPass` (`passes/overlay-passes.ts`) keys on `(page, unit, popFrame)`; `popFrame` is
   the frame index inside the pop window, `done` after it, so static frames still reuse the upload.
   `captionAt` also returns the unit's first-shown ms.
8. **Band to viz:** pass the resolved preset through `VisualCatalog.captionBox`
   (`mcp/src/ports/catalog.port.ts`), `viz-visual-catalog.adapter.ts`, `plan-edit.ts` `visualFrames`,
   `split-setup.ts`, viz `safe-area.ts`, so split layout and lower plates use the real band.

## Edge cases (each becomes a test)

Text and layout

- Word wider than a line (URL, German compound): shrink to `minTextPx`, then mid-word wrap with
  `CAPTION_WORD_SPLIT` (existing). It may add a line beyond the preset's `max` (also true today);
  render's real band covers it, plan_edit's band may be smaller: known limitation, written in the slot contract.
- Very fast speech in `"word"` mode: units < 120 ms already merge (`caption-units.ts`).
- `chars` larger than fits: the real-font fits check still caps the line.
- Uppercase `ß`→`SS`, Devanagari, emoji: plate widths from shaped widths; plate height fixed per line.
- RTL unchanged (`CAPTION_RTL_UNSUPPORTED`). Override/replace text measured after replacement; with
  reveal the replaced text appears at the original word's time.

Preset rules

- Unknown preset; preset named for a style with only the implicit `default`; `defaultPreset` missing;
  empty `presets`; non-opaque colours; overlapping line plates; plate or pop room not fitting above `bottomY`;
  outline without stroke; text equal to plate/pill colour (`style:check`).
- Karaoke and reveal on a one-unit page and across pages (each page restarts).
- Pop on a 120 ms unit, on the last word before a pause or cut (clipped), at 24/29.97/60 fps, at a line end.
- Keyword with no emphasis words (warning); keyword pill on a split word.

Tweaks

- Out of range (pop 1.5, chars 40, size too big to fit) → `CAPTION_TWEAK_INVALID`.
- Not applicable → `CAPTION_TWEAK_IGNORED`. `bottomY` onto the face → face avoidance moves captions.
- Tweaks + style swap → re-checked. Tweaks without a preset → applied to the default.

Placement and other layers

- Face avoidance, cue anchors, split layout and lower plates use the preset's real band.
- Non-9:16 canvases: radius, padding and pop headroom scale like sizes; region clamped; `VISUAL_CAPTIONS_MAY_MOVE` kept.

Plans and editing

- Old plan (no preset, no tweaks) → default, identical output, identical planId.
- `captions.enabled: false` → no captions; preset and tweaks ignored.
- Style swap to a style lacking the preset → error on the same revise; undo restores.
- Story mode and multi-canvas renders: same path, preset resolved once per render.

Determinism and speed

- Same plan → same frames on Mac/Windows/Linux (fixed curves, no randomness).
- `RenderReport.captionEvents` identical across presets (with `none`/`keyword` they still describe timing).
- Pop repaints only frames inside its window; smoke-set render time compared before/after.

## Build order (each step merges green; Mural and billboard-fixture golden smoke unchanged every time)

- **A.** Port change (preset set) + parser v2 + implicit default. Byte-identical.
- **B.** Line rule through layout, band, placement, cue anchors; a test fixture style with one preset per
  line mode; fixture stills.
- **C.** Schema `captions.preset` + `captions.tweaks` + decision 0011; validation; preset to
  `captionBox`/viz; `list_assets`; the three edit ops.
- **D.** Treatments: none, soft, strong, outline, box plates.
- **E.** Highlights: none, colour, box, karaoke, keyword.
- **F.** Animated highlights: pop (curve, cache key, draw order) and reveal (fixed positions); speed check.
- **G.** Mural stand-in presets (`classic` default = today, `karaoke-box`, `word-pop`, `reveal`,
  `keyword`), labelled in `styles/mural/README.md`; Mural guide note; docs (`docs/styles/slot-contract.md`,
  `styles/README.md`, `docs/progress.md`).

## Done means

- An agent can list a style's presets, put one (and tweaks) in a plan, and the render shows it.
- Every axis value renders and has a still in the fixture style.
- Mural and billboard golden renders unchanged; existing planIds unchanged.
- Caption timing (80 ms target) the same for every preset.
- Every edge case above has a passing test; `pnpm check` green on Mac, Windows and Linux CI.
- Smoke-set render time shows no real slowdown.

## Non-goals

Bilingual line (next), per-segment preset switching, user-chosen colours or fonts, clone-to-preset
mapping, RTL captions, animated plates.
