---
'@reelsmith/viz': minor
'@reelsmith/render': minor
'@reelsmith/encode': minor
'@reelsmith/mcp': minor
---

Video B-roll from the user's own folder. viz's `video` template (full-screen or split) draws an
image item with `frameMs`; render asks a new `ClipFrames` port for that frame before each output
frame (`FramePasses.prepare`) and paints it like a picture. encode's `openClipFrames` decodes each
clip on screen with ffmpeg (video only, cover-cropped to the box at the reel's frame rate, two
frames read ahead, stopped when the clip leaves the screen) and `inspectClip` finds a clip's
liveliest stretch. find_broll lists MP4/MOV clips; get_broll turns one into a `video` visual
starting there (pass analysisId to size it to the line).
