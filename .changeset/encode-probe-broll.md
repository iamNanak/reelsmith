---
'@reelsmith/encode': minor
---

`Encode.probeBroll`: describes one B-roll file as an image or a video (display size after rotation,
video length). HEIC/HEIF is found by its `ftyp` brand, not the extension; on macOS it is converted
once with the built-in `sips` into `<workDir>/broll-cache/<hash>.png` and reused, on Windows and
Linux it fails with `BROLL_HEIC_UNSUPPORTED` and a "save as JPEG or PNG" hint. Files FFmpeg cannot
describe, and audio-only files, fail with `BROLL_UNSUPPORTED`. New optional `EncodeDeps.fileHead`.
