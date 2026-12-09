---
'@reelsmith/render': minor
'@reelsmith/mcp': minor
---

render: `subtitlesFor` facade (plan + analysis + frame rate + reel length → subtitle cues, ignoring
`captions.enabled` and the style, never upper-cased; `SUBTITLES_EMPTY` when no words are kept), plus
`formatSrt`, `formatVtt` and `SubtitleCue` exports. mcp: `SubtitleMaker` port with a real adapter
(render's facade) and a fake, wired into the container (the `export_subtitles` tool comes next).
