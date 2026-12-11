---
'@reelsmith/mcp': minor
---

`render` takes `enhanceAudio` (`off`, `light`, `standard`, `strong`: voice clean-up) and
`censor` (`bleep` or `mute` curse words from a built-in English and Hinglish list plus the
user's words, masked in the captions and in `export_subtitles` as `f***`); the job result says
what was done (`voice`) and warns `CENSOR_NO_MATCH` when nothing matched. New quick tool
`brand_vocabulary` keeps the user's brand terms in `.work/brand-vocabulary.json`; `plan_edit`
adds a `captions.replace` rule for each one heard in the kept words and lists them as
`brandRules`. The `edit_reel` prompt and server instructions mention all three.
