---
'@reelsmith/render': minor
---

Captions honour `captions.replace`: a word joined to a replaced span stretches that span's
caption unit and adds no text, so "3D -printed" shows as one word. Featured spoken text
(anchored-text binder) now uses the dictionary text (an anchor starting inside a span shows the
whole span once); per-word overrides still do not apply there. `BindInput` gains
`captionOverrides`. Glyph, RTL and word-split hints mention `captions.replace`.
