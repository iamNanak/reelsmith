---
'@reelsmith/encode': minor
---

`openReelEncoder` takes an optional `voice`: `enhance` (`light`, `standard`, `strong`) runs a
voice clean-up on the cut speech before the mix (high-pass, `afftdn` denoise with its 25 ms
latency taken back out, a presence lift, de-essing and slow soft-knee compression), and
`censor` (`bleep` or `mute`, source time ranges) hides words with a per-sample `aeval` gate and
a 1 kHz tone. Music still ducks under the cleaned voice; loudness is set afterwards as before.
`checkToolchain` now also requires `acompressor`, `aeval`, `afftdn`, `deesser`, `equalizer` and
`highpass` (all LGPL, in every standard FFmpeg build).
