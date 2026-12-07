---
'@reelsmith/encode': patch
---

Source mode (stream copy) now holds the last picture when the audio outlasts the video, as frame
mode already does. A `-t 30 -c copy` trim whose video ends a frame early no longer fails
`OUTPUT_INVALID`.
