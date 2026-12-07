# Open-Source AI Reels Editor — Engineering Brief

> Local copy of the engineering brief (Claude Doc, 6 Dec 2026), so agents and contributors can read
> it without access to claude.ai. Original: https://claude.ai/artifact/HLZtNmtsNVU3dHGSvQpERZ
>
> Re-exported from the doc on 7 Dec 2026 (doc revision 19), links included. The doc's two drawn
> diagrams (architecture, build timeline) are written out here as a text diagram and a table. The
> doc is the source of truth: if this file and the doc disagree, re-pull this file from the doc.

## Goal

We are building an open-source, local-first AI reels editor: a user hands a raw phone clip to their
own AI agent (Claude Code, Claude Desktop, Codex, OpenCode) and gets back a finished,
hand-edited-looking vertical video. The target is feature parity with
[OrionEdits](https://orionedits.com/) in about 10 weeks, then beating it on quality and Windows
support.

### What "done" means for v1.0

- Input: a raw clip of 10–60 s (or a topic/script for a no-footage story video). Output: an MP4 in
  9:16, plus 16:9, 1:1, 4:5 and 4:3.
- Every edit has five layers: cuts (dead air and fillers removed), typography (word-by-word
  captions), motion graphics, sound (music ducked under voice, SFX), and camera moves (zooms and
  punch-ins).
- At least 9 designer-made styles, including text placed behind the speaker, plus animated data
  visuals (counters, charts, maps, timelines, cards) built from what the speaker says.
- "Clone a creator": learn cut pace, caption style and music from 3–5 of a creator's reels.
- Revisions in plain words, with undo/redo on a timeline.
- Runs fully on the user's machine on macOS 12+ and Windows 10/11, with no footage upload and no AI
  credits sold: the AI reasoning runs on the user's own agent subscription.

### Where we beat OrionEdits

- Text-behind-speaker works on Windows too (OrionEdits is Mac-first for this).
- Linux support.
- Open source, so users and contributors can add styles.
- Output that looks designed, not AI-generated: designers author the motion, the AI only makes edit
  decisions.

## OrionEdits teardown

OrionEdits is not a web editor: it is a local MCP server plus a render engine that plugs into the
user's AI coding agent, which does all the reasoning. Its maker reports $8,706 revenue in its first
month, November 2026 ([X post](https://x.com/Nishanttiwaari/status/2127422801028272148)).

### How it works

1. User buys, then runs a one-line installer (`curl … | bash` on Mac, `irm … | iex` on Windows);
   download is about 320 MB, no admin rights ([docs](https://orionedits.com/docs/)).
2. The installer registers the MCP with every supported agent it finds; first edit triggers a
   one-time Google sign-in ([MCP page](https://orionedits.com/mcp)).
3. User asks in plain words, e.g. "make ~/Desktop/take1.mov into a Layercut short", or runs a slash
   command such as `/orionedits-layercut`.
4. The agent reads the transcript and a few stills, calls the editing tools, and a local engine
   renders the MP4 into Movies/OrionEdits (Mac) or Videos\OrionEdits (Windows).
5. A `look` tool returns stills of the edit so the agent can check its own work; this is why a
   vision-capable model is required.

### Product surface

| Item              | Detail                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------- |
| Hosts             | Claude Code, Claude Desktop, Codex, OpenCode, Antigravity; not the ChatGPT website or app   |
| OS                | macOS 12+ (Apple silicon and Intel), Windows 10/11 64-bit; no Linux                         |
| Input             | Raw phone clip, ideally vertical, 10–60 s; Vox Collage takes a topic or script              |
| Output            | MP4 with cuts, captions, motion graphics, SFX, music; canvases 9:16, 16:9, 1:1, 4:5, 4:3    |
| Styles            | 9 skills: Billboard, Layercut, Spiral, Vox Collage, Eclipse, Explainer, Wine, Aurora, Retro |
| Clone a creator   | Downloads 3–5 of a creator's latest reels, measures cuts and captions, saves the style      |
| Extras            | 30 caption styles, music library ducked under voice, SFX, optional desktop timeline app     |
| Pricing           | $29/month, $99/year, $99 lifetime (India launch price $29); no refunds                      |
| Payments and auth | Razorpay and Dodo Payments; Google sign-in tied to the purchase                             |

### What we observed on the live site (checked 6 Dec 2026)

- Billboard sample: one huge glowing lime word per phrase ("store", "nobody", "orders") sits behind
  the speaker's head, with small context words above it. The speaker's cap overlaps the word,
  confirming per-frame person segmentation.
- Layercut sample: an italic serif caption word, heavy motion-blur zoom transitions, a full-screen
  kinetic type card ("SUDDENLY YOU'RE HUNGRY") with pill chips, and a dotted globe graphic behind
  the speaker.
- Every sample MP4 is H.264 + AAC, muxed by FFmpeg (`Lavf62.12.100`) with libx264 (core 165,
  slow-preset settings, CRF 24–27). These may be web re-encodes, but they show an FFmpeg/x264
  pipeline, not browser MediaRecorder output.
- Marketing site: Astro, Cloudflare, PostHog, Meta Pixel; backend at `api.orionedits.com`.

### Inferred internals (not confirmed by OrionEdits)

- The 320 MB bundle with a `.app`, an `orionedits-mcp` launcher and a `.cmd` shim on Windows points
  to a bundled Node/Electron runtime plus FFmpeg and ML models.
- Text-behind-you is "Mac first" and some looks put graphics in front on Windows
  ([Otto comparison](https://ottoreel.com/alternatives/orionedits/)). With a macOS 12 minimum, this
  strongly suggests Apple Vision person segmentation, which has no built-in Windows equivalent.
- Styles are fixed templates the agent fills in; the agent does not design motion from scratch.

## Architecture and language

The AI agent only produces a structured edit plan; a deterministic engine we own turns that plan
plus designer templates into pixels. This split is what keeps output from looking AI-generated.

**The agent makes decisions; our engine renders every pixel**

```
User's AI agent
  Claude Code · Claude Desktop · Codex · OpenCode: chooses style, cuts, words to feature
        │
        ▼
MCP server (TypeScript, stdio)
  tools: analyze · plan_edit · render · look · clone_style
        │
        ├──▶ Analysis                    Style templates
        │      whisper.cpp word timing     designer-made Lottie
        │      Silero VAD dead-air cuts    fonts, LUTs, SFX
        │      face + person masks         AI fills slots only
        │             │                         │
        ▼             ▼                         │
Edit plan (JSON)                                │
  cuts, captions, zooms, template slots, audio  │
  checked against schema                        │
        │                                       │
        ▼                                       ▼
Render core (Skia + Skottie + HarfBuzz)
  layers: background → big text → masked speaker → captions → graphics
  masks: Apple Vision (Mac) · ONNX Runtime (Windows, Linux)
        │
        ▼
FFmpeg + OS hardware encoder
  music ducking, loudnorm, H.264/AAC → MP4 in Movies or Videos
        │
        └──▶ look: stills back to agent
```

The agent calls `analyze`, writes a JSON edit plan with `plan_edit`, calls `render`, then inspects
stills with `look` and revises until it is satisfied.

### Language: TypeScript, with native libraries for the heavy work

- TypeScript (Node 22) for the MCP server, edit planner, timeline model, job orchestration and
  desktop UI. The official MCP SDK is most mature here, the UI is web tech anyway, and one type
  system shares the edit-plan schema across all modules.
- Native binaries called as child processes: FFmpeg, whisper.cpp, a small Swift helper for Apple
  Vision, ONNX Runtime models.
- Compositor starts on `skia-canvas` in Node; only if profiling shows it is the bottleneck, port
  that one module to Rust (`skia-safe` + `ort`).
- Python is optional, only for pro sidecars (WhisperX, high-quality matting).
- Go was considered and rejected: cgo for Skia, ONNX and whisper removes its cross-compile
  advantage, and its UI and Lottie ecosystem is thin.

### Repo layout (monorepo, pnpm workspaces)

- `packages/mcp` — MCP server and tool definitions
- `packages/schema` — edit-plan and timeline types (zod), the contract every module codes against
- `packages/analyze` — transcription, VAD, filler detection, face and person masks
- `packages/render` — Skia compositor, Lottie playback, caption renderer
- `packages/encode` — FFmpeg graph builder, audio mix
- `packages/clone` — creator style extraction; packages/viz — motion-graphics data visuals (charts,
  counters, maps, timelines)
- `native/` — Swift Vision helper, prebuilt binaries per OS
- `styles/` — one folder per designer template
- `apps/desktop` — optional timeline editor
- `tests/golden` — golden clips and expected renders

## Code standards

The codebase follows SOLID, ports-and-adapters architecture, and small modular files: every package
exposes one public API, hides its internals, and swaps OS-specific tools behind interfaces. Lint
rules enforce this, so agents cannot drift from it.

### SOLID, applied to this project

| Principle             | Rule here                                                                                      | Example                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Single responsibility | One reason to change per module                                                                | `CaptionLayout` computes word positions; `CaptionPainter` only draws them |
| Open/closed           | New styles and effects are added by registering them, never by editing the render core         | `styleRegistry.register(billboardStyle)`                                  |
| Liskov substitution   | Every implementation of an interface passes the same contract tests                            | `AppleVisionMasker` and `OnnxMasker` both pass `masker.contract.test.ts`  |
| Interface segregation | Small, focused interfaces, no god objects                                                      | `Transcriber`, `Masker`, `Encoder`, `StyleTemplate`, `Effect`             |
| Dependency inversion  | Domain and use cases depend on interfaces; concrete adapters are wired in one composition root | `packages/mcp/src/container.ts` builds the object graph                   |

### Design patterns to use

- **Ports and adapters (hexagonal):** FFmpeg, whisper.cpp, Apple Vision and ONNX sit behind ports;
  the domain never spawns a process.
- **Strategy:** pick masker, encoder and transcriber per OS and quality mode at runtime.
- **Factory:** `createPlatformAdapters(os)` returns the right strategy set.
- **Registry / plugin:** styles, effects, transitions and caption presets self-register;
  contributors add a folder, not a switch case.
- **Pipeline:** rendering is an ordered list of layer passes (background → big text → masked speaker
  → captions → graphics), each a small class with one `render(frame, ctx)` method.
- **Command:** every user edit ("remove this cut", "swap style") is a command object with `apply`
  and `undo`; this gives undo/redo for free.
- **Builder:** `FilterGraphBuilder` assembles FFmpeg filter graphs step by step instead of string
  concatenation.
- **Observer:** render progress is an event stream the MCP server relays to the agent.
- **Result type:** expected failures (missing model, unsupported codec) return a typed `Result`;
  exceptions are only for bugs.

### Folder structure inside every package

```text
packages/render/
  src/
    domain/                 # pure types and rules, no I/O, no imports from adapters
      timeline.ts
      layer.ts
    application/            # use cases that orchestrate the domain
      render-timeline.ts
    ports/                  # interfaces the domain needs
      masker.port.ts
      canvas.port.ts
    adapters/               # concrete implementations of ports
      skia/
        skia-canvas.adapter.ts
      lottie/
        skottie-player.adapter.ts
    effects/                # one folder per effect, self-registering
      glow/
        glow.effect.ts
        glow.sksl
        glow.test.ts
        index.ts
      grain/
        ...
    index.ts                # the package's only public API
  test/
    contract/               # shared contract tests for every port
  package.json
```

The same shape repeats in `analyze`, `encode`, `clone` and `mcp`. Styles live outside code in
`styles/<name>/` with `template.json` (Lottie), `slots.schema.json`, `fonts/`, `preview.mp4` and
`README.md`.

### Formatting and size rules (enforced in CI)

- No long one-liners: Prettier with `printWidth: 100`; one statement per line; no nested ternaries;
  chained calls broken one per line.
- Small units: functions ≤ 40 lines, files ≤ 300 lines, cyclomatic complexity ≤ 10, nesting depth ≤
  3, at most 3 parameters (pass an options object beyond that).
- Named exports only, no default exports; no barrel files except each package's `index.ts`.
- TypeScript strict mode plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- Layer boundaries checked by dependency-cruiser: `domain` imports nothing from `adapters`, packages
  import each other only through `index.ts`, and no import cycles.
- File names in kebab-case with a role suffix: `*.port.ts`, `*.adapter.ts`, `*.effect.ts`,
  `*.test.ts`.

### Tooling (all open source)

| Tool                                                                                                                                         | Purpose                                            | License  |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------- |
| [pnpm](https://github.com/pnpm/pnpm) workspaces + [Turborepo](https://github.com/vercel/turborepo)                                           | Monorepo installs and cached builds                | MIT; MIT |
| [typescript-eslint](https://github.com/typescript-eslint/typescript-eslint) (flat config) + [Prettier](https://github.com/prettier/prettier) | Lint and format                                    | MIT; MIT |
| [dependency-cruiser](https://github.com/sverweij/dependency-cruiser)                                                                         | Enforce layers and forbid cycles                   | MIT      |
| [Knip](https://github.com/webpro-nl/knip)                                                                                                    | Find unused files, exports and dependencies        | ISC      |
| [Vitest](https://github.com/vitest-dev/vitest)                                                                                               | Unit and contract tests                            | MIT      |
| [zod](https://github.com/colinhacks/zod)                                                                                                     | Runtime validation of the edit plan and MCP inputs | MIT      |
| [Changesets](https://github.com/changesets/changesets)                                                                                       | Versioning and changelogs per package              | MIT      |
| [Lefthook](https://github.com/evilmartians/lefthook)                                                                                         | Pre-commit lint, format and typecheck              | MIT      |

## What to use

Every core dependency below is permissively licensed (MIT, BSD, Apache or similar), so the project
itself can ship under Apache-2.0. Anything copyleft or non-commercial is an optional download, never
bundled by default. Verify each license at the pinned version before release.

| Area                         | Use                                                                                  | Where to get it                                                                                                                                                                                                                             | License                            | Notes                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------- |
| Agent integration            | MCP TypeScript SDK                                                                   | [modelcontextprotocol/typescript-sdk](https://github.com/modelcontextprotocol/typescript-sdk), npm `@modelcontextprotocol/sdk`                                                                                                              | MIT / Apache-2.0                   | stdio transport; tools can return base64 images (our `look` tool)                |
| App language                 | TypeScript on Node 22 LTS                                                            | nodejs.org                                                                                                                                                                                                                                  | MIT                                | MCP server, planner, timeline model, orchestration, UI                           |
| Desktop shell                | Electron (default) or Tauri 2                                                        | [electron/electron](https://github.com/electron/electron), [tauri-apps/tauri](https://github.com/tauri-apps/tauri)                                                                                                                          | MIT; MIT/Apache-2.0                | Electron if UI and preview need Chromium; Tauri for a smaller install            |
| Decode, cut, mix, encode     | FFmpeg (LGPL build)                                                                  | [ffmpeg.org](https://ffmpeg.org)                                                                                                                                                                                                            | LGPL-2.1+                          | `loudnorm`, `sidechaincompress` ducking, `lut3d` grades; call as a child process |
| H.264 encode                 | VideoToolbox (Mac), Media Foundation/NVENC/QSV (Windows), OpenH264 fallback          | OS APIs; [cisco/openh264](https://github.com/cisco/openh264)                                                                                                                                                                                | OS; BSD-2                          | Keeps the FFmpeg build LGPL; offer libx264 only as a user-installed option       |
| Compositor                   | Skia via `skia-canvas` (Node); later `skia-safe` (Rust) if speed demands             | [google/skia](https://skia.org), [samizdatco/skia-canvas](https://github.com/samizdatco/skia-canvas), [rust-skia/rust-skia](https://github.com/rust-skia/rust-skia)                                                                         | BSD-3; MIT; MIT                    | GPU blur, glass, blend modes, masks                                              |
| Designer motion              | After Effects + Bodymovin export to Lottie; render with Skottie (in Skia) or rlottie | [airbnb/lottie-web](https://github.com/airbnb/lottie-web) (Bodymovin), [Samsung/rlottie](https://github.com/Samsung/rlottie)                                                                                                                | MIT                                | AI fills text, colour, timing slots; never authors motion                        |
| Text shaping                 | HarfBuzz (bundled in Skia) + licensed display fonts                                  | [harfbuzz/harfbuzz](https://github.com/harfbuzz/harfbuzz), [Google Fonts](https://fonts.google.com)                                                                                                                                         | MIT; OFL                           | Captions are drawn by us, not by a subtitle filter                               |
| Transcription (default)      | whisper.cpp                                                                          | [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp)                                                                                                                                                                             | MIT                                | Single binary, Metal/CPU/Vulkan; no Python                                       |
| Transcription (pro mode)     | WhisperX                                                                             | [m-bain/whisperX](https://github.com/m-bain/whisperX)                                                                                                                                                                                       | BSD-2 (check pyannote model terms) | wav2vec2 forced alignment for word timing; optional Python sidecar               |
| Speech detection             | Silero VAD                                                                           | [snakers4/silero-vad](https://github.com/snakers4/silero-vad)                                                                                                                                                                               | MIT                                | Dead-air cuts; ONNX model                                                        |
| Cut-list reference           | auto-editor                                                                          | [WyattBlue/auto-editor](https://github.com/WyattBlue/auto-editor)                                                                                                                                                                           | Unlicense                          | Study its thresholds and padding; we reimplement in TS                           |
| ML runtime                   | ONNX Runtime                                                                         | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime)                                                                                                                                                                           | MIT                                | CoreML on Mac, DirectML on Windows, CPU fallback                                 |
| Person mask (Mac)            | Apple Vision person segmentation                                                     | Apple SDK (macOS 12+)                                                                                                                                                                                                                       | OS                                 | Small Swift helper binary called from Node                                       |
| Person mask (all OS)         | MediaPipe selfie segmentation, BiRefNet for stills                                   | [google-ai-edge/mediapipe](https://github.com/google-ai-edge/mediapipe), [ZhengPeng7/BiRefNet](https://github.com/ZhengPeng7/BiRefNet)                                                                                                      | Apache-2.0; MIT                    | Run through ONNX Runtime; this closes OrionEdits' Windows gap                    |
| Promptable masks             | SAM 2                                                                                | [facebookresearch/sam2](https://github.com/facebookresearch/sam2)                                                                                                                                                                           | Apache-2.0                         | Fix-up tool when auto-mask fails                                                 |
| Face tracking                | MediaPipe face detection                                                             | same as above                                                                                                                                                                                                                               | Apache-2.0                         | Centre punch-ins and zooms on the face                                           |
| Creator cloning              | yt-dlp, PySceneDetect, PaddleOCR, librosa                                            | [yt-dlp](https://github.com/yt-dlp/yt-dlp), [Breakthrough/PySceneDetect](https://github.com/Breakthrough/PySceneDetect), [PaddlePaddle/PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), [librosa](https://github.com/librosa/librosa) | Unlicense; BSD-3; Apache-2.0; ISC  | Cut rate, caption font/position, music tempo                                     |
| Music and SFX                | Commissioned or CC0 packs                                                            | e.g. Freesound filtered to CC0                                                                                                                                                                                                              | CC0 / owned                        | Never ship tracks without clear redistribution rights                            |
| Licensing backend (optional) | Cloudflare Workers + D1, Google OAuth loopback flow                                  | cloudflare.com                                                                                                                                                                                                                              | Service                            | Only if a paid tier exists                                                       |

**Mac vs Windows parity rule:** every style must render identically on both. Where Apple Vision is
used on Mac, the ONNX path must be validated against it on the same test clips.

## Open-source graphics, effects and visualization

Every effect, chart, icon, font and sound the user sees comes from open-source code or CC0/OFL
assets, so the whole project stays redistributable. Code libraries compute geometry and motion; our
Skia renderer draws them, so everything looks consistent.

### Code libraries (bundled)

| Need                                                                      | Use                                                                                                    | Where                                                                                                                                                                                       | License                              | How we use it                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------- |
| Charts in videos (bars, lines, counters, chart races)                     | D3 modules (`d3-scale`, `d3-shape`, `d3-interpolate`, `d3-ease`)                                       | [d3/d3](https://github.com/d3/d3)                                                                                                                                                           | ISC                                  | Compute chart geometry and tweened values per frame; draw with Skia       |
| Declarative chart specs                                                   | Vega-Lite (render to SVG)                                                                              | [vega/vega-lite](https://github.com/vega/vega-lite)                                                                                                                                         | BSD-3                                | AI picks a chart spec; we render static frames to SVG and animate in Skia |
| Rich chart types                                                          | Apache ECharts (server-side SVG mode)                                                                  | [apache/echarts](https://github.com/apache/echarts)                                                                                                                                         | Apache-2.0                           | Pies, gauges, radar, heatmaps as SVG layers                               |
| Map animations                                                            | `d3-geo` + world-atlas TopoJSON + Natural Earth                                                        | [d3/d3-geo](https://github.com/d3/d3-geo), [topojson/world-atlas](https://github.com/topojson/world-atlas), [naturalearthdata.com](https://www.naturalearthdata.com)                        | ISC; ISC; public domain              | Country highlights and zoom-ins                                           |
| Transitions                                                               | gl-transitions, ported to SkSL                                                                         | [gl-transitions/gl-transitions](https://github.com/gl-transitions/gl-transitions)                                                                                                           | MIT (check each transition's header) | Wipes, zoom blur, glitch, ripple between cuts                             |
| Shader effects (glow, grain, chromatic aberration, light leaks, vignette) | Skia runtime effects (SkSL), written in-house                                                          | [skia.org/docs/user/sksl](https://skia.org/docs/user/sksl/)                                                                                                                                 | BSD-3                                | Procedural, so no stock overlay footage to license                        |
| Lottie playback                                                           | Skottie (in Skia), lottie-web for in-app preview                                                       | [google/skia](https://skia.org), [airbnb/lottie-web](https://github.com/airbnb/lottie-web)                                                                                                  | BSD-3; MIT                           | Designer templates, animated stickers, lower thirds                       |
| Particles and confetti                                                    | Small in-house particle system (reference: canvas-confetti)                                            | [catdad/canvas-confetti](https://github.com/catdad/canvas-confetti)                                                                                                                         | ISC                                  | Bursts on key words                                                       |
| Icons                                                                     | Lucide, Tabler Icons, Phosphor                                                                         | [lucide-icons/lucide](https://github.com/lucide-icons/lucide), [tabler/tabler-icons](https://github.com/tabler/tabler-icons), [phosphor-icons/core](https://github.com/phosphor-icons/core) | ISC; MIT; MIT                        | SVG icons on cards and chips                                              |
| Emoji                                                                     | Noto Emoji                                                                                             | [googlefonts/noto-emoji](https://github.com/googlefonts/noto-emoji)                                                                                                                         | OFL-1.1 / Apache-2.0                 | Emoji in captions                                                         |
| Fonts                                                                     | Google Fonts under OFL (e.g. Inter, Anton, Bebas Neue, Archivo Black, Instrument Serif, Space Grotesk) | [google/fonts](https://github.com/google/fonts)                                                                                                                                             | OFL-1.1                              | Bundle per style; OFL allows embedding and redistribution                 |

### Assets (CC0 or owned, safe to bundle)

| Asset                                | Source                                                                                             | License            | Notes                                                           |
| ------------------------------------ | -------------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------- |
| Textures, paper, grain plates, HDRIs | [Poly Haven](https://polyhaven.com), [ambientCG](https://ambientcg.com)                            | CC0                | Paper board for Explainer-type styles, studio backdrops         |
| UI clicks, whooshes, impacts         | [Kenney audio packs](https://kenney.nl/assets), [Freesound](https://freesound.org) filtered to CC0 | CC0                | Check every Freesound file's license individually               |
| Background music                     | Commissioned tracks, or CC0-only picks from [Free Music Archive](https://freemusicarchive.org)     | CC0 / owned        | No CC-BY-NC or "free for YouTube" tracks in the bundle          |
| Colour looks                         | LUTs we author in DaVinci Resolve or darktable, exported as `.cube`                                | Owned              | Applied with FFmpeg `lut3d` or in Skia                          |
| B-roll and photos                    | Pexels / Pixabay APIs, fetched on demand at the user's request                                     | Their own licenses | Never bundle; their terms forbid redistributing a stock library |

### Open-source tools for the designer

- [Glaxnimate](https://glaxnimate.org) (Lottie editor), [Inkscape](https://inkscape.org) (SVG),
  [Blender](https://www.blender.org) (3D loops rendered with alpha), [Krita](https://krita.org)
  (textures). The tools are GPL, but files made with them belong to the designer, so templates stay
  Apache-licensed.
- After Effects + Bodymovin remains acceptable if the designer prefers it; only the exported Lottie
  JSON ships.

**Avoid in the bundle:** LottieFiles marketplace animations (custom license, not open source), Lygia
shaders (non-OSI license), Twemoji graphics (CC-BY attribution needed in every video), Fontshare and
other "free" fonts without OFL, and MusicGen or other models whose weights are non-commercial.

## Motion graphics and data visualization

The product turns numbers, comparisons, steps and places the speaker mentions into animated visuals
(counters, charts, maps, timelines, cards), using the same split as styles: the AI decides what to
show and when, designer-made templates decide how it looks, and our engine renders it. This matches
OrionEdits' plates, charts and cards and goes further with a full visual catalog.

### What the user gets

- Automatic: the agent spots "visual moments" in the transcript ("revenue grew 3x", "three steps",
  "from Delhi to Dubai") and places a visual exactly on the spoken words.
- On request: "add a bar chart comparing our price to the competitors", "show a timeline of 2019 to
  2026", or a pasted CSV.
- No-footage mode: a topic or script becomes a full explainer built only from visuals, cards and
  captions.
- Every visual is editable later in plain words ("make the bars blue", "slow the counter"), using
  the same command/undo system as cuts.

### Visual catalog (v1.0 ships the first 8)

| Template              | Shows                                              | Data it needs                    |
| --------------------- | -------------------------------------------------- | -------------------------------- |
| Stat counter          | One big number rolling up, with a label            | value, unit, label               |
| Comparison bars       | 2–5 items side by side                             | labels, values                   |
| Line reveal           | A trend drawn left to right, end point highlighted | series of (x, y)                 |
| Progress ring / gauge | Share of a whole                                   | value, max                       |
| Before / after split  | Two states with a wipe                             | two labels, two values or images |
| Steps list            | Numbered steps that tick in one by one             | 2–6 short items                  |
| Timeline              | Dated milestones along an axis                     | dates, labels                    |
| Map highlight         | Countries or cities lit up, optional route line    | place names                      |
| Bar chart race        | Rankings changing over time                        | items × periods                  |
| Quote / headline card | A quote or news-style headline with source         | text, source                     |
| Pie / donut           | Parts of a whole (≤ 5 slices)                      | labels, values                   |
| Flow diagram          | Boxes and arrows for a process                     | nodes, edges                     |

### How it works

1. The agent calls `find_visual_moments`, which returns candidate spans from the transcript with
   their word timestamps.
2. The agent writes a `VizSpec` for each chosen moment and calls `add_visual`; zod validates it
   against the template's slot schema.
3. The engine computes layout and motion with D3 scales, shapes and easing, then draws every frame
   with Skia, timed to the word timestamps.
4. Designer-made parts (frames, backgrounds, icons, entry animations) come from the template's
   Lottie file; data-driven parts (bar lengths, numbers, map paths) are computed per frame.
5. The agent calls `look` on the frames where the visual appears and fixes anything unreadable
   before the final render.

### VizSpec example

```json
{
  "template": "comparison-bars",
  "anchor": { "startWord": 41, "endWord": 52 },
  "layout": "behind-speaker",
  "data": {
    "title": "Monthly cost",
    "unit": "USD",
    "items": [
      { "label": "Agency", "value": 2000 },
      { "label": "Freelancer", "value": 600 },
      { "label": "Our tool", "value": 29, "highlight": true }
    ]
  },
  "theme": "style-default"
}
```

The agent never writes drawing or animation code; it only fills this spec. The `theme` inherits
colours and fonts from the active reel style, so visuals match the rest of the edit.

### Design rules built into every template

- One point per visual; the highlighted item uses the accent colour and everything else stays
  neutral.
- Readable on a phone: text at least 4% of frame height, no more than 5 bars or slices, numbers
  rounded for speech ("3.2M", not "3,214,889").
- Stays out of platform UI: no text in the bottom 20% or right 12% of a 9:16 frame, where captions
  and app buttons sit.
- Motion: entry 300–500 ms with ease-out, values settle on the stressed word, exit before the next
  visual; no bouncing or random wiggle.
- Placement modes: full-screen card, lower plate, or behind the speaker using the person mask,
  chosen by the template's slot schema.
- Numbers are only ever taken from the transcript, the script or the user's data; if a number is
  unclear the agent asks instead of guessing.

### Code layout

```text
packages/viz/
  src/
    domain/          # VizSpec types, slot schemas, design rules
    application/     # find-visual-moments.ts, build-visual.ts
    layout/          # D3-based scales, shapes, map projections
    templates/       # one folder per template, self-registering
      comparison-bars/
        comparison-bars.template.ts
        slots.schema.ts
        motion.ts
        comparison-bars.test.ts
        index.ts
    index.ts
styles/<name>/viz/   # per-style Lottie frames, colours, icons for each template
```

The module follows the same SOLID and folder rules as the rest of the code, and uses only the
open-source libraries listed above (D3 modules, d3-geo with Natural Earth, Skia, Skottie, icon sets
under ISC or MIT). It is built in Phase 2 by its own agent, and a project skill
`add-visual-template` documents how to add a template.

## What not to use

The biggest risk is output that looks AI-generated, so anything that lets the model author motion or
styling is out.

| Avoid                                                                      | Why                                                                                                                                                                                               | Use instead                                                                                             |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Remotion                                                                   | Output from AI-written React compositions looks templated; free only for companies of up to 3 people, then per-render or per-seat fees ([pricing](https://www.remotion.dev/docs/license/pricing)) | Skia compositor + designer Lottie templates                                                             |
| AI-written CSS/GSAP animation (including HyperFrames as an authoring tool) | Same default easing, gradients and card layouts every time; GSAP's license is free but not OSI open source                                                                                        | HyperFrames is acceptable only as a renderer for designer-built templates, never for AI-authored motion |
| libx264 / FFmpeg GPL builds in the default bundle                          | GPL obligations on every distributor                                                                                                                                                              | LGPL FFmpeg + OS hardware encoders + OpenH264                                                           |
| RobustVideoMatting in the default bundle                                   | GPL-3.0                                                                                                                                                                                           | MediaPipe / BiRefNet via ONNX; RVM as an optional user download                                         |
| MatAnyone / MatAnyone 2 in the default bundle                              | Research license that restricts commercial use                                                                                                                                                    | Optional "studio quality" download with the license shown; default stays permissive                     |
| Python as a hard requirement                                               | Breaks one-line installs, adds hundreds of MB, version conflicts                                                                                                                                  | Native binaries; Python only for optional pro sidecars (WhisperX)                                       |
| Raw OpenAI Whisper timestamps                                              | Segment-level timing drifts, so word-by-word captions go out of sync                                                                                                                              | whisper.cpp word timestamps, or WhisperX alignment                                                      |
| FFmpeg `drawtext` / ASS subtitles for styled captions                      | Limited typography, no per-word animation curves                                                                                                                                                  | Captions drawn in Skia with HarfBuzz                                                                    |
| Random "shake" and stock zooms                                             | Reads as cheap; ignores where the face is                                                                                                                                                         | Keyframed moves driven by face tracking                                                                 |
| Cloud upload of footage or selling AI credits                              | Breaks the local-first promise; adds cost and privacy risk                                                                                                                                        | All processing on device; reasoning on the user's own agent                                             |
| Scraped music or SFX                                                       | Takedowns and legal exposure                                                                                                                                                                      | Owned or CC0 audio only                                                                                 |
| Go as the main language                                                    | cgo is needed for Skia/ONNX/whisper, losing Go's easy cross-compile; weak UI and Lottie ecosystem                                                                                                 | TypeScript app layer + native libraries (Rust only for a hot compositor path)                           |

## Build plan

The plan reaches a Mac-only v0.1 in 3 weeks and a cross-platform v1.0 in 10 weeks, with one lead
engineer steering parallel Claude agents and one motion designer.

### Timeline: v1.0 ships after 10 weeks in three gated phases

Plan assumes work starts Monday 7 Dec 2026; shift all dates together.

| Item                     | Dates           |
| ------------------------ | --------------- |
| Setup and spikes         | Dec 7 – Dec 13  |
| Phase 1: first version   | Dec 7 – Dec 27  |
| Golden-clip suite ready  | Dec 18          |
| **Gate: v0.1 on Mac**    | **Dec 27**      |
| Phase 2: parity          | Dec 28 – Jan 24 |
| Phase 3: ship            | Jan 25 – Feb 14 |
| Designer: 1 style a week | Dec 7 – Feb 7   |
| **Gate: v1.0 release**   | **Feb 14**      |

A phase starts only when the previous gate's exit criteria pass on the golden-clip suite.

### Phase 1: first version (weeks 1–3)

1. Week 1: freeze the edit-plan schema in `packages/schema`; this is the contract every agent codes
   against. Spike Apple Vision vs MediaPipe masks and whisper.cpp timing on 10 clips.
2. MCP server with `analyze`, `plan_edit`, `render`, `look`; registered in Claude Code, Codex and
   OpenCode.
3. Pipeline: transcription, dead-air and filler cuts, word-by-word captions, FFmpeg encode, music
   ducking.
4. Text-behind-speaker via Apple Vision; 2 designer styles (Billboard, Layercut).
5. Exit criteria: a 30 s raw clip becomes a postable Billboard reel on an M1 Mac in under 3 minutes,
   with no manual steps.

### Phase 2: parity (weeks 4–7)

1. Windows and Linux masks through ONNX Runtime, matched against the Mac output.
2. Remaining 7 styles, including a no-footage story mode (topic or script in, video out).
3. Face-tracked zooms, SFX library, colour LUTs, all five canvases, and the motion-graphics
   visualization engine with its first 8 templates.
4. Creator cloning from user-supplied reels: cut rate, caption style, music tempo saved as a style
   profile.
5. Revisions in plain words with undo/redo on the timeline model.
6. Exit criteria: all 9 styles pass the definition of done on Mac and Windows.

### Phase 3: ship (weeks 8–10)

1. One-line installers for Mac and Windows, Apple notarization, Windows code signing, auto-update.
2. Optional desktop timeline app; docs site; contributor guide for adding styles.
3. Nightly CI smoke tests against each host agent.
4. Exit criteria: clean install on fresh Mac and Windows machines, golden suite green, reviewer
   sign-off.

### Agent workstreams

Run 5–6 at once on core modules; the rest on tests, installers and docs.

| #   | Workstream                            | Package            | Weeks             | Depends on          |
| --- | ------------------------------------- | ------------------ | ----------------- | ------------------- |
| 1   | MCP server and tool design            | `packages/mcp`     | 1–3, then upkeep  | schema              |
| 2   | Edit-plan schema and timeline model   | `packages/schema`  | 1, then revisions | none                |
| 3   | FFmpeg graph, cuts, audio mix         | `packages/encode`  | 1–4               | schema              |
| 4   | Transcription and word alignment      | `packages/analyze` | 1–3               | none                |
| 5   | Dead-air and filler detection         | `packages/analyze` | 2–4               | 4                   |
| 6   | Person masks on Mac (Swift helper)    | `native/vision`    | 1–3               | none                |
| 7   | Person masks on Windows/Linux (ONNX)  | `packages/analyze` | 3–6               | 6 for parity checks |
| 8   | Skia compositor and Lottie playback   | `packages/render`  | 1–6               | schema, styles      |
| 9   | Caption renderer                      | `packages/render`  | 2–5               | 4, 8                |
| 10  | Creator cloning                       | `packages/clone`   | 5–7               | 4, 8                |
| 11  | Installers, signing, updates          | `apps/`, CI        | 6–10              | 1                   |
| 12  | Golden-clip harness and frame-diff CI | `tests/golden`     | 1–10              | none                |

### Rules for the agents

- One agent per package; changes to `packages/schema` go through the lead only.
- Every PR must re-render the golden suite and attach before/after stills.
- Agents never write animation code for styles; they implement the template slot loader only.

**Effort estimate:** about 10 weeks with agents; a solo developer without agents would need roughly
4–6 months for the same scope. Style quality, not code, sets the pace.

## Running parallel agents

Start in one Claude Code session directly on `main` until the scaffold and schema are committed.
Then fan out: one agent per package, each in its own git worktree, merging back to `main` through
pull requests. Commands below follow the current Claude Code docs on
[worktrees](https://code.claude.com/docs/en/worktrees.md),
[agent teams](https://code.claude.com/docs/en/agent-teams.md) and
[settings](https://code.claude.com/docs/en/settings.md).

### Step 1: work directly on main (days 1–3, one lead session)

New worktrees branch from the remote default branch by default, so `main` must already hold the
contract every agent codes against.

1. `git init`, push an empty repo, then run `claude` in the main checkout and accept the trust
   prompt.
2. Have the lead session create the monorepo scaffold, `packages/schema` (edit-plan types),
   `CLAUDE.md`, `.claude/settings.json`, `.worktreeinclude`, and the golden-clip test harness.
3. Add `.claude/worktrees/` to `.gitignore`.
4. Commit and push `main`. From here on, only the lead changes `packages/schema`.

### Step 2: shared settings (commit as `.claude/settings.json`)

These rules always allow web search and fetch, pre-approve routine build commands, and leave pushes
and deletes to prompt. Each teammate's allow rules apply after they trust the folder once.

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "permissions": {
    "allow": [
      "WebSearch",
      "WebFetch",
      "Bash(pnpm *)",
      "Bash(node *)",
      "Bash(ffmpeg *)",
      "Bash(ffprobe *)",
      "Bash(git status)",
      "Bash(git diff *)",
      "Bash(git add *)",
      "Bash(git commit *)",
      "Bash(git fetch *)",
      "Bash(git rebase *)"
    ],
    "deny": ["Read(./.env)", "Read(./.env.*)"]
  },
  "env": {
    "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"
  }
}
```

`.worktreeinclude` (copies gitignored files into every new worktree):

```text
.env.local
models/
```

### Step 3: `CLAUDE.md` rules every agent loads

```markdown
# Project rules

- Open source first. Allowed licenses for bundled code and assets: MIT, BSD, Apache-2.0, ISC,
  Unlicense, OFL, CC0. GPL, AGPL, non-commercial or custom licenses only as optional user downloads.
- Before adding any dependency, search the web for its latest version and license and note both in
  the PR.
- You own only your package. Never edit packages/schema; ask the lead.
- Never write animation code for styles; styles are designer Lottie templates with slots.
- Every PR re-renders tests/golden and attaches before/after stills.
```

### Step 4: fan out into worktrees

**Option A, one terminal per workstream** (recommended for the 5–6 core packages). Each command
creates `.claude/worktrees/<name>/` on a branch `worktree-<name>`:

```bash
claude --worktree mcp
claude --worktree encode
claude --worktree analyze
claude --worktree render
claude --worktree vision-mac
claude --worktree golden-tests
```

Give each session its workstream brief from the table above as its first message. In a worktree a
fresh checkout has no `node_modules`, so the first instruction is `pnpm install`.

**Option B, an agent team from the lead session** (experimental; enabled by the `env` key above).
Teammates share the lead's checkout rather than getting their own worktrees, so start the lead
inside a worktree (for example `claude --worktree team`) and name owners so no two teammates edit
the same files:

```text
Spawn 4 teammates; each edits only the folder it owns:
- "caption" owns packages/render/captions
- "clone" owns packages/clone
- "installer" owns apps/ and CI
- "docs" owns docs/
Each opens a PR to main when its task passes the golden suite.
```

**Option C, subagents for short jobs** (tests, refactors, license audits). Add `isolation: worktree`
to the agent file so its edits stay off `main`:

```markdown
---
name: license-auditor
description: Checks every dependency's license against CLAUDE.md and reports violations
isolation: worktree
---

Search the web for each dependency's current license, compare against the allowed list, and report.
```

Start with 3–5 parallel agents; the docs advise this size because coordination overhead and token
use grow with every teammate.

### Step 5: merge back and keep in sync

1. Each worktree commits, pushes its branch, and opens a PR to `main`.
2. CI runs the golden suite; the lead reviews and squash-merges.
3. Every other worktree runs `git fetch origin` and `git rebase origin/main` at least daily.
4. Schema changes land on `main` first, from the lead session, before any package uses them.

### Step 6: clean up

- Exiting a worktree session prompts to keep or remove it; gitignored files like `.env.local` are
  not counted as work, so copy them out first.
- `git worktree list` shows all worktrees; `git worktree remove <path>` deletes one
  (`git worktree unlock` first if git says it is locked).

## Claude Code skills to install

Install the open-source Superpowers plugin for every engineer and agent, add a few Anthropic skills,
and write project skills for the procedures this codebase repeats. Skills are Markdown playbooks
Claude loads automatically when a task matches.

### Superpowers (MIT, [obra/superpowers](https://github.com/obra/superpowers))

Install in Claude Code with `/plugin install superpowers@claude-plugins-official`, or
`/plugin marketplace add obra/superpowers-marketplace` then
`/plugin install superpowers@superpowers-marketplace`. It also installs in Codex (plugin search) and
OpenCode.

| Skill                                          | When we use it                                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| brainstorming                                  | Before designing a new package or style; asks questions and plays back the spec     |
| writing-plans                                  | Turns each workstream brief into small tasks with file paths and verification steps |
| subagent-driven-development                    | Runs each planned task in a fresh subagent with a review after every task           |
| dispatching-parallel-agents                    | Runs independent tasks concurrently inside one session                              |
| using-git-worktrees                            | Creates the isolated branch and checks a clean test baseline before work starts     |
| test-driven-development                        | Red-green-refactor for every domain module and contract test                        |
| systematic-debugging                           | Root-cause process for render, sync and mask bugs                                   |
| verification-before-completion                 | Forces a real re-render of the golden suite before claiming a fix works             |
| requesting-code-review / receiving-code-review | Review against the plan, findings ranked by severity                                |
| finishing-a-development-branch                 | Verifies tests, then opens the PR or merges, and cleans up the worktree             |

### Anthropic skills ([anthropics/skills](https://github.com/anthropics/skills); check each skill's license)

- **mcp-builder:** guidance for designing MCP tools and servers; use it for `packages/mcp`.
- **skill-creator:** for writing and testing our own project skills below.
- **frontend-design:** for the optional desktop timeline app's UI.
- **webapp-testing:** Playwright-based testing of the desktop app's web UI.

### Project skills to write (commit in `.claude/skills/`)

| Skill                   | What it teaches the agent                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `add-style`             | Folder layout for `styles/<name>/`, slot schema, registry entry, golden renders, Mac/Windows parity check |
| `add-effect`            | New SkSL effect folder, self-registration, contract test, preview still                                   |
| `ffmpeg-graph`          | Use `FilterGraphBuilder`, never raw strings; loudness and ducking presets; encoder choice per OS          |
| `golden-render`         | Run the golden suite, compare SSIM and caption timing, attach before/after stills to the PR               |
| `dependency-check`      | Search the web for latest version and license, compare with the allowed list, record both in the PR       |
| `native-binary-release` | Build, sign and checksum whisper.cpp, the Swift Vision helper and ONNX models per OS                      |
| `code-standards`        | The SOLID table, folder shape and size limits above, with a short checklist to run before every commit    |

Make `CLAUDE.md` point to these: "Before starting a task, check `.claude/skills/` and the
Superpowers skills, and follow the matching one."

## Quality bar and testing

A release ships only when the golden-clip suite renders on Mac and Windows and a human reviewer
approves every style side by side with the OrionEdits samples.

### Golden-clip suite

- 30 real clips by week 2: podcast, talking head, walk-and-talk, low light, backlit, two speakers,
  Hinglish/Hindi, noisy room, hair and hands crossing the face.
- Every PR re-renders the suite; frame-diff (SSIM) and caption-timing checks gate the merge.
- A reviewer watches each changed style at full speed on a phone before merge.

### Numeric targets

| Check                       | Target                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| Caption word timing         | Within 80 ms of the spoken word on the golden suite                                                     |
| Filler and dead-air removal | No clipped word starts or ends; 120–200 ms padding at cuts                                              |
| Person mask                 | No visible halo at 1080×1920; no flicker between frames                                                 |
| Loudness                    | −14 LUFS integrated, −1 dBTP peak; music ducked 10–14 dB under speech                                   |
| Output                      | Source frame rate kept, 1080×1920 H.264 High, AAC 48 kHz, plays in Instagram, TikTok, YouTube uploaders |
| Render time                 | 30 s clip renders in under 3 min on an M1 Air and a mid-range Windows laptop                            |
| Install                     | One command, no admin rights, signed and notarized, under 400 MB                                        |

### Definition of done for a style

- [ ] Designer-authored template exported to Lottie and checked into `styles/<name>/`
- [ ] Slot schema documented (which words, colours, timings the AI may fill)
- [ ] Renders identically on Mac and Windows on the golden suite
- [ ] Works in all five canvases (9:16, 16:9, 1:1, 4:5, 4:3)
- [ ] Reviewer sign-off against the OrionEdits equivalent

## Risks and open questions

| Risk                                                      | Impact                               | Mitigation                                                                                      |
| --------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Style quality depends on a motion designer, not on agents | Output looks generic; parity slips   | Hire or contract a designer from week 1; about 1 week per style                                 |
| Windows mask quality below Apple Vision                   | Text-behind effect breaks on Windows | Benchmark MediaPipe, BiRefNet and SAM 2 on the golden suite in week 2; pick per-style fallbacks |
| Review bandwidth with 12 agents                           | Merged bugs, inconsistent code       | Run 5–6 agents on core modules; give the rest test, installer and docs work                     |
| Code signing and notarization delays                      | Release blocked by OS warnings       | Buy Apple Developer and Windows signing certificates in week 1                                  |
| Platform terms for downloading creators' reels            | Legal exposure for the clone feature | Clone only from files or URLs the user provides; analyse locally; never redistribute            |
| Host apps change MCP behaviour                            | Tools stop loading after an update   | CI smoke test against Claude Code, Codex and OpenCode every night                               |

### Open questions for the next engineer

- Project license: Apache-2.0 (recommended) or AGPL with a paid tier?
- Electron or Tauri for the optional timeline app?
- Which 3 styles ship first? Proposed: Billboard, Layercut, Aurora (all text-behind-speaker, the
  highest-value effect).
- Do we offer a paid hosted tier later, or stay fully free and local?

## Sources

- [OrionEdits home](https://orionedits.com/), [docs](https://orionedits.com/docs/),
  [MCP install page](https://orionedits.com/mcp), inspected live in a browser on 6 Dec 2026
- [Otto vs OrionEdits comparison](https://ottoreel.com/alternatives/orionedits/)
- [Founder's revenue post on X](https://x.com/Nishanttiwaari/status/2127422801028272148)
- [HyperFrames repository](https://github.com/heygen-com/hyperframes)
- [Remotion license and pricing](https://www.remotion.dev/docs/license/pricing)
- [MCP TypeScript SDK server docs](https://ts.sdk.modelcontextprotocol.io/documents/server.html)
- [WhisperX repository](https://github.com/m-bain/whisperx)
- [MatAnyone 2 paper](https://arxiv.org/html/2512.11782v2)
