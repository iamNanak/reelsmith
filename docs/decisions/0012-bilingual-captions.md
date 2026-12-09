# 0012: Bilingual captions (translation line)

**Status:** accepted on 2026-12-09 by Nanak (Phase 1 lead).

## Context

Creators want a translated second line under each caption page (for example Hinglish speech with
English below). The rule "the agent decides, the engine draws" still holds: the user's own agent
writes the translation text into the plan, and the engine lays it out. There is no cloud
translation, no credits and no bundled translation model. Only a lead may change
`packages/schema`, and only by adding optional fields within v1.

## Decision

Schema (new file `packages/schema/src/domain/caption-translation.ts`, one optional line in
`caption.ts`):

```
captions.translation = {
  lang: "hi-Latn",                 // language code such as en, hi, hi-Latn, pt-BR
  segments: [{ startWord, endWord, text }],   // 1-400 segments, text 1-120 characters
  show?: boolean                   // false: subtitle file only, nothing drawn
}
```

| Question          | Decision                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------- |
| Key               | Transcript word ranges, inclusive. Same handle as emphasis, overrides and visual anchors                       |
| Limits            | Text 120 characters, 400 segments, unknown keys rejected, `endWord >= startWord`                               |
| Order, duplicates | Order does not matter (the engine sorts). Segments sharing a word are an error (`CAPTION_TRANSLATION_OVERLAP`) |
| Show flag         | `show: false` keeps the translation for subtitle files only. Checks still run on it                            |
| Size floor        | The translated line may shrink to 60 px at 1920 frame height. The main line keeps its 4 % floor                |
| Placement         | Always below the main line, never highlighted                                                                  |
| Right-to-left     | Arabic and Hebrew text is an error (`CAPTION_TRANSLATION_RTL_UNSUPPORTED`): no layout and no bundled font      |
| Look              | Designed per style in `captions.json`. A style without a `translation` block returns a clear error             |
| Subtitle files    | Two files later (spoken language and translation), one cue per segment. Not part of this schema step           |

Checks in `analysis-check-translation.ts` (need only the plan and the analysis): `WORD_OUT_OF_RANGE`,
`CAPTION_TRANSLATION_OVERLAP`, `_CUT`, `_PARTLY_CUT`, `_GAPS`, `_SPLITS_SPAN`, `_RTL_UNSUPPORTED`.
Checks that need the style (hidden, too long, unsupported) come with the render work.

## Why word ranges and not pages or words

Pages differ per canvas, preset, tweak and font, and a plan renders several canvases at once, so a
translation keyed on pages would be wrong on some of them. Per-word translation does not work
because languages reorder words (Hindi is subject-object-verb, English is subject-verb-object).
A word range survives cuts, revise, undo, style swaps and every canvas. It only breaks on
re-transcription, which already forces a new `analysisId` and a rewritten plan.

## Why no defaults

`translation` and `show` use `.optional()` with no `.default()`. A plan id is a hash of the plan's
canonical JSON, so a default would add a key to every parsed plan and change every existing plan
id (see 0011). A test in `packages/schema/test/caption-plan-id.test.ts` pins that an old plan keeps
its recorded id.

## Consequences

- Old plans, styles and renders are unchanged; renders without a translation stay byte-identical.
- Pages, layout, paint, validation, edit commands and MCP tools follow in later steps.
- Clone (matching a creator's translation look) is a non-goal.
