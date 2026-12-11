---
'@reelsmith/encode': minor
---

`openReelEncoder` takes an optional `voice`: `enhance` (`light`, `standard`, `strong`) runs a
voice clean-up on the cut speech before the mix (high-pass, `afftdn` denoise with its 25 ms
latency taken back out, a presence lift, slow soft-knee compression, then de-essing), and
`censor` (`bleep` or `mute`, source time ranges) hides words with a per-sample `aeval` gate and
a 1 kHz tone. Before the loudness pass, `levelVoice` measures the voice alone with and without
the clean-up and adds the difference back (`makeupDb`), so music sits under the cleaned voice
exactly as it did under the raw one; loudness is set afterwards as before.
`checkToolchain` now also requires `acompressor`, `aeval`, `afftdn`, `deesser`, `equalizer` and
`highpass` (all LGPL, in every standard FFmpeg build).
