---
'@reelsmith/encode': minor
---

`grabFrames({ path, atMs, maxSize, signal })` on the Encode facade: up to 8 JPEG stills
(≤ 400 KB each, longest edge = maxSize, never upscaled), past-the-end times clamped to the last
frame, duplicates removed; errors `GRAB_TOO_MANY`, `GRAB_TIME_INVALID`, `GRAB_SIZE_INVALID`.
`openSourceFrames` gains `onWarning` (`MASK_SHORT`, `MASK_NOT_FOUND`, `MASK_UNREADABLE`,
`HDR_APPROXIMATE`); a missing or broken mask no longer fails a render, and a short mask is padded
with alpha 255. encode now runs on `@reelsmith/platform`'s process runner; the temporary
`createNodeProcessRunner` export is gone and `createNodeOutputFs` wraps platform's `WorkFs`.
