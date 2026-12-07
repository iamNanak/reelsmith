---
'@reelsmith/encode': minor
---

`makeBackdrop` writes story mode's no-footage clip: a three-colour gradient turning at a fixed
0.045 rad/s under a soft vignette, at the canvas size and frame rate asked, with exact-length
silence or the user's voiceover after a lead-in (padded to the last frame). Encoded and verified
like a reel, written as `.part` and renamed. Codes: `BACKDROP_INVALID`, `VOICEOVER_NO_AUDIO`,
`STORY_TOO_LONG`. `gradients`, `vignette` and `adelay` join `REQUIRED_FILTERS`.
