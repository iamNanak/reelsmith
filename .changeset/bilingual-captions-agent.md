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
`@reelsmith/edit`. The `plan_edit` description and the `edit_reel` prompt say when and how to
write one.
