---
'@reelsmith/render': minor
'@reelsmith/edit': minor
'@reelsmith/mcp': minor
---

Agents can write bilingual captions (decision 0012). `plan_edit` and `render` check a translation
against the style: `CAPTION_TRANSLATION_HIDDEN` (captions off), `CAPTION_TRANSLATION_UNSUPPORTED`
(the preset has no second-line design) and a `CAPTION_TRANSLATION_TOO_LONG` length hint.
`list_assets` shows each preset's second line (size, about how many characters per line, lines).
`revise` takes `set_caption_translations`, `set_caption_translation`, `clear_caption_translation`,
`clear_caption_translations` and `set_caption_translation_show`, backed by undoable commands in
`@reelsmith/edit` (`set_caption_translations` without `show` keeps the current one). The
`plan_edit` description and the `edit_reel` prompt say when and how to write one. The render
engine draws it: a style's `captions.json` can give a `translation` block (`sizePx`,
`lineHeight`, `gapPx`, `color`, optional `maxLines`, `uppercase`, `font`), and each caption page
gets its segment's translation laid out and painted under its main lines, in the block's own font
or else the caption font chain, never highlighted.
