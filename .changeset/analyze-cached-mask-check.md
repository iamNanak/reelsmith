---
'@reelsmith/analyze': patch
---

A cached analysis that says `masks.person: 'ready'` but whose `person-mask.mkv` was deleted no
longer comes back as is: analyze runs only the mask stage again and saves the result. If that
fails, the analysis records `'unavailable'` and warns through `onWarning`; a cancel still returns
`ABORTED`. `FileInspector` gains `exists({ path })` (a cheap file check, no hashing), implemented
by the node and fake adapters.
