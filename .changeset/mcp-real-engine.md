---
'@reelsmith/mcp': minor
---

Real engine wiring: `createContainer({ mode: 'real' })` (now async) runs @reelsmith/analyze,
render and encode through one adapter per port in `src/adapters/real/`. ffmpeg is found and
checked once at start-up; when it is missing or unfit the server still starts and every tool
answers `TOOL_MISSING` with the install hint (replaces `ENGINE_NOT_WIRED`). Missing whisper
models or whisper-cli come back from analyze as `MODEL_MISSING` / `TOOL_MISSING`; a missing
Vision helper is a logged warning. Styles come from `REELSMITH_STYLES_DIR`, else the repo's
`styles/`. Contract suites run every engine port against the fake and the real adapter; the fakes
now answer `CLIP_NOT_FOUND`, `ABORTED` and `STYLE_UNKNOWN` like the real ones and set
`media.frameRate`. New root command `pnpm mcp:smoke <clip>` makes a real reel through the five
tools and runs the golden checks on it.
