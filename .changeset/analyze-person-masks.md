---
'@reelsmith/analyze': minor
---

Real person masks with Apple Vision: `createNodeAnalyzeDeps` now wires an `AppleVisionMasker`
(ffmpeg → `reelsmith-vision segment --quality balanced` → FFV1 `person-mask.mkv`, display
orientation, longest side ≤ 960, one frame per grid frame, checked after writing). Pass
`{ masks: false }` to turn it off. A mask failure never fails the analysis: it gives
`masks.person: 'unavailable'` and a warning through the new `AnalyzeRequest.onWarning`
(`TOOL_MISSING`, `HELPER_BLOCKED` with the `xattr` hint, `UNSUPPORTED_OS`, `MASK_FAILED`,
`DISK_FULL`, `FRAME_RATE_UNKNOWN`). `Masker.mask` requests now carry `media`. Audio-only files
return `CLIP_NO_VIDEO` instead of `INPUT_CORRUPT`. Tools now run through `@reelsmith/platform`.
`pipelineVersion` is 2, so analyses cached before this change are redone.
