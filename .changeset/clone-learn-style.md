---
'@reelsmith/clone': minor
---

First "clone a creator" pipeline: `createCloner(deps).learnStyle({ files, name, id })` measures
3–5 local reels and returns a `StyleProfile` (checked against `StyleProfileSchema`) with warnings
and a per-reel summary. Cut pace comes from FFmpeg per-frame scene scores (`select='gte(scene,0)'`
plus `metadata=print`) and a peak detector that also catches quiet jump cuts; caption placement
from a pure-TS text-band heuristic on downscaled grey frames (no OCR); music tempo from a pure-TS
onset envelope and autocorrelation on decoded PCM, with `music.present` false for speech, noise or
silence. Caption case is 'mixed' unless an optional `CaptionTextReader` (OCR) is supplied; the
bundled one answers 'unavailable'. Links are refused (`URL_NOT_SUPPORTED`): nothing is downloaded.
Ships `createNodeCloneDeps` (FFmpeg through `@reelsmith/platform`, no shell) and fakes for tests.
No new third-party dependencies.
