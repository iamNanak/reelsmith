---
'@reelsmith/mcp': minor
'@reelsmith/analyze': minor
'@reelsmith/studio': minor
'@reelsmith/viz': minor
---

Long videos in the user's B-roll folder (a trailer, news footage) are cut into shots: scdet cuts,
black, fading, near-still and short stretches left out, title cards used only on a line naming
the file, cached by file key in `<assets>/footage`. `source_broll` gives each picture beat fresh
1.5–3 s pieces of those shots as muted `video` visuals, started mid-shot. New tool `find_footage`
lists the shots per file with thumbnails and in-points. analyze exports `sceneDetectArgs` and
`parseSceneChanges`. Studio's B-roll tab shows the shots per file and swaps a footage visual's
shot.
Shots are cropped of letterbox bars, burned-in bottom text and corner logos, wide footage plays as
a 4:3 window on white, shots blown up past 1.3x are never used, no shot repeats in a reel, and a
render with footage writes a credits file. viz's `video` template takes `crop`, `onWhite` and
`sourceUrl`, and a full-width picture inside the frame is exempt from the safe-area check.
analyze adds a `TextFinder` port with an Apple Vision adapter (`reelsmith-vision text`) and a
no-op off macOS; picked footage windows with burned-in text are re-cropped or dropped.
