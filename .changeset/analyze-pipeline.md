---
'@reelsmith/analyze': minor
---

First analyze pipeline: `createAnalyzer(deps).analyzeClip` (ffprobe, whisper-cli, Silero VAD,
fillers, dead air, padded cut suggestions, stills), `personMaskPath`, `MODEL_CATALOG`, real node
adapters and fakes. Person masks report `unavailable` until the Vision helper lands.
