---
'@reelsmith/render': minor
---

B-roll pictures can be decoded: an `ImageDecoder` port with a napi adapter (EXIF orientation and
colour profile applied, scaled down to fit, JPEG and PNG), a blurred and darkened backdrop for the
fit layout that stays opaque to the edges, and a cache that decodes each file once per box size.
