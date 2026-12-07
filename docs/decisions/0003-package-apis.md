# 0003: Package APIs for Phase 1

Status: accepted (Dec 7); revised Dec 8 to match the merged code. Change only through the lead.

Before building anything, check the work board in [`../progress.md`](../progress.md).

Packages are built in parallel by separate agents, so each one codes against these signatures.
Shared types (`EditPlan`, `Analysis`, `Timeline`, `PlanIssue`, `Result`, `EngineError`,
`FrameRate`, `RenderReport`) come from `@reelsmith/schema`. Expected failures return
`Result<T, EngineError>`; exceptions are for bugs only. Every long call takes an `AbortSignal`
and an optional progress callback `(p: { stage: string; percent: number; note?: string }) => void`.

## `@reelsmith/platform` (new, shared adapters)

```ts
interface Command { file: string; args: readonly string[]; cwd?: string; env?: Record<string, string> }
interface RunOptions {
  signal?: AbortSignal;            // abort → SIGTERM, then SIGKILL after 2 s
  stdin?: 'ignore' | 'pipe';       // 'pipe' exposes a writable `stdin` on RunningProcess
  onStderrLine?: (line: string) => void;
}
interface ProcessOutput { exitCode: number; stdout: Uint8Array; stderrTail: string } // last 64 KB
interface ProcessError { kind: 'not-found' | 'not-executable' | 'exit' | 'signal' | 'aborted';
  command: string; exitCode?: number; signal?: string;
  cause?: string /* errno when spawn failed, e.g. EACCES, EMFILE */; stderrTail: string }
interface ProcessRunner {
  run(cmd: Command, opts?: RunOptions): Promise<Result<ProcessOutput, ProcessError>>;
  // streaming: write frames to stdin / read raw stdout with backpressure
  spawn(cmd: Command, opts?: RunOptions): RunningProcess;
}
interface RunningProcess {
  readonly stdin: NodeJS.WritableStream | null;
  readonly stdout: NodeJS.ReadableStream;
  done(): Promise<Result<{ exitCode: number; stderrTail: string }, ProcessError>>;
}
interface WorkFs {
  writeFileAtomic(path: string, data: string | Uint8Array): Promise<void>; // temp + rename
  readText(path: string): Promise<Result<string, EngineError>>;
  freeBytes(dir: string): Promise<number>;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
  list(dir: string): Promise<string[]>;
  ensureDir(dir: string): Promise<void>;
}
nextFreeName(base: string, existing: ReadonlySet<string>): string // "take1.mp4" → "take1 (2).mp4"
createNodeProcessRunner(): ProcessRunner
createNodeWorkFs(): WorkFs
findBinary(name: string, env?: NodeJS.ProcessEnv): Promise<string | undefined> // PATH + /opt/homebrew/bin
```

Rules: `Command.env` REPLACES the child's whole environment (Node behaviour); to add one
variable pass `{ ...process.env, X }`. `writeFileAtomic` throws on disk-full, so callers check
`freeBytes` before large writes. Arguments are always an array, never a shell string. Child stdio is always piped; nothing
is inherited (stdout of the MCP server is the protocol).

## `@reelsmith/analyze`

```ts
createAnalyzer(deps: AnalyzeDeps): { analyzeClip(req: AnalyzeRequest): Promise<Result<Analysis, EngineError>> }
// AnalyzeRequest: { path /* absolute, resolved by mcp */; workDir /* <home>/.work */;
//   language? /* whisper code or 'auto'; pass it when known: auto mislabels accented English */;
//   onProgress?; signal? }
createNodeAnalyzeDeps(opts: NodeDepsOptions): AnalyzeDeps   // real adapters, for the mcp container
defaultModelDirs(env?, home?): string[]                      // REELSMITH_MODELS_DIR, then ~/Library/Application Support/Reelsmith/models
personMaskPath(analysis, workDir): string | undefined        // <workDir>/<id>/person-mask.mkv when masks.person === 'ready'
interface Masker { mask(req: { input: string; outDir: string; media: Analysis['media'];
  signal?: AbortSignal }): Promise<Result<'none' | 'ready' | 'unavailable', EngineError>> }
// AnalyzeRequest also takes onWarning?: (w: EngineError) => void (mask problems arrive here)
// NodeDepsOptions.masks?: boolean (default true; false = no-op masker)
```

Analysis always includes `media.frameRate`. A mask failure never fails the analysis: it sets
`masks.person: 'unavailable'` and calls `onWarning` with `TOOL_MISSING` (helper not built),
`HELPER_BLOCKED`, `UNSUPPORTED_OS`, `MASK_FAILED`, `DISK_FULL` or `FRAME_RATE_UNKNOWN`. Only
`ABORTED` fails the analysis. Helper lookup: `REELSMITH_VISION_BIN`, then
`native/vision/bin/reelsmith-vision`, then PATH. `pipelineVersion` is 2 (ids end in `-v2`). Codes: `CLIP_NOT_FOUND`, `CLIP_TOO_SHORT` (< 1 s),
`CLIP_TOO_LONG` (> 180 s), `CLIP_NO_VIDEO`, `INPUT_CORRUPT`, `TOOL_MISSING`, `MODEL_MISSING`,
`TRANSCRIBE_FAILED`, `VAD_FAILED`, `HELPER_BLOCKED`, `FRAME_RATE_UNKNOWN`, `ABORTED`.

### Person mask file (decision, Dec 8)

`person-mask.mkv`: FFV1, `gray` pixels, one frame per **video** frame on `media.frameRate` (when audio runs past the video, the mask is
shorter than `durationMs` × fps),
**not cropped**, at the source's display aspect (rotation applied), scaled so the longest side
is at most 960 px. encode scales it to the source's display size and then runs the same
select/cover-fit graph as the video, so mask and picture always line up. A mask more than one
frame short is padded: up to 2 missing frames repeat the last mask frame; beyond that the
missing frames get alpha 255 and encode warns `MASK_SHORT`.

## `@reelsmith/encode`

```ts
createEncode(deps: { runner: ProcessRunner; ffmpegPath: string; ffprobePath: string; fs: OutputFs }): {
  checkToolchain(signal?): Promise<Result<ToolchainInfo, EngineError>>;
  openSourceFrames(req: { analysis; timeline; maskPath?; hdr?: HdrStrategy; signal? })
    : Result<FrameSource, EngineError>;   // 1080×1920 RGBA, kept frames only, alpha = mask (255 without)
  openReelEncoder(req: { analysis; timeline; outPath; music?: ReelMusic /* file resolved by mcp */;
    onProgress?; signal? }): Promise<Result<FrameSink, EngineError>>; // <outPath>.part, verified, renamed
  encodeSourceReel(req): Promise<Result<SourceReelResult, EngineError>>; // no render pass (fallback)
  grabFrames(req: { path; atMs: readonly number[] /* ≤ 8, clamped, de-duplicated */; maxSize; signal? })
    : Promise<Result<GrabbedFrame[] /* { atMs, jpeg } */, EngineError>>; // ≤ 400 KB each, never upscaled
}
```

`openSourceFrames` also takes `onWarning?: (w: { code; message }) => void`, called before the
first frame: `MASK_SHORT`, `MASK_NOT_FOUND`, `MASK_UNREADABLE` (render goes on without a mask),
`HDR_APPROXIMATE`. mcp copies these into `RenderReport.issues`. grabFrames codes:
`GRAB_TOO_MANY` (> 8), `GRAB_TIME_INVALID`, `GRAB_SIZE_INVALID` (maxSize 16–4096),
`GRAB_TOO_LARGE`, `CLIP_NOT_FOUND`, `CLIP_NO_VIDEO`, `INPUT_CORRUPT`, `ABORTED`.
`createNodeOutputFs(work?)` wraps platform's WorkFs (platform has no `rename` yet).

The caller picks a free output name (`nextFreeName`); encode never overwrites.

## Frame ports (render defines them; encode exports the same shapes)

```ts
interface RgbaFrame {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}
interface FrameSource {
  readonly frameRate: FrameRate;
  readonly frameCount: number;
  frames(): AsyncIterable<RgbaFrame>;
}
interface FrameSink {
  write(frame: Uint8Array): Promise<void>; // resolves when accepted (backpressure)
  close(): Promise<Result<{ outputPath: string }, EngineError>>;
  abort(): Promise<void>;
}
```

encode must not import render (and vice versa). The mcp container passes encode's objects where
render expects its ports, so `tsc` fails if the shapes drift.

## `@reelsmith/render`

Built (W1, Dec 7):

```ts
createRenderer(deps: { stylesDir: string; fontsDir?: string }): {
  render(req: { plan: EditPlan; analysis: Analysis; source: FrameSource; sink: FrameSink;
    onProgress?: ProgressFn; signal?: AbortSignal }): Promise<Result<RenderReport, EngineError>>;
  listStyles(): Promise<{ id: string; title: string; slots: unknown /* JSON Schema */ }[]>;
  validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
}
```

`render` never closes the sink on failure; it calls `sink.abort()` and returns the error. It
renders `source.frameCount` frames (encode's count), not the timeline length. Codes:
`STYLE_UNKNOWN` (with did-you-mean), `TEMPLATE_INVALID`, `FONT_MISSING`, `SOURCE_SHORT`
(source more than 1 frame short), `ENCODE_FAILED` (a sink rejection with no code), `ABORTED`,
plus plan-issue codes such as `FEATURED_WORD_CUT` (the first error's code). Report warnings:
`MASK_UNAVAILABLE`, `CAPTION_GLYPH_MISSING`.

**Rejection shape across packages:** `FrameSource.frames()` and `FrameSink.write()` reject with an
`Error` that carries `error: EngineError` (encode's `EncodeFailure`). render reads that shape
without importing encode, and keeps the code.

**Style fonts:** a style's `fonts/<fName>.ttf|otf` is loaded for the matching Lottie font name.
Captions use a fixed default look for now (88 px, white, yellow highlight); a style-level caption
look is needed before Billboard v0. Fonts
are bundled (Noto Sans Bold, Noto Sans Devanagari Bold, Noto Emoji; OFL) in
`packages/render/assets/fonts/`; system fonts are never used.

## `@reelsmith/mcp`

Composition root only (`src/container.ts`): it is the one place that imports analyze, render,
encode and platform together. `createContainer({ mode: 'real' | 'fake', findBinary?, overrides? })
: Promise<Result<Container, EngineError>>` (async: real mode looks up binaries and checks ffmpeg).
Fake mode stays the default for tool tests. Real mode never crashes on a missing tool: ffmpeg
missing or unfit → every tool answers `TOOL_MISSING` with the install hint; whisper or a model
missing → only `analyze` fails (`TOOL_MISSING` / `MODEL_MISSING`); Vision helper missing → a
logged warning. Styles come from `REELSMITH_STYLES_DIR`, else the repo's `styles/` (never from
test fixtures). Analyze warnings go to the server log (the `ClipAnalyzer` port has no warnings
field). `plan_edit` rejects Phase 2 plan fields the engine cannot draw yet (`visuals`,
`camera`, `grade`, `audio.sfx`) with `FEATURE_NOT_YET`, like `CANVAS_NOT_YET` for canvases. The finished `RenderReport` is kept in the job record, not next to
the MP4. mcp resolves music track ids to files (no bundled music in Phase 1).

## Native helper `native/vision` → `reelsmith-vision`

```
reelsmith-vision segment --in-size WxH --out-size WxH --quality fast|balanced|accurate [--ema A]
  stdin: BGRA frames (W*H*4 bytes each)  stdout: gray8 frames (out W*H bytes each)
  stderr: JSON lines {"event":"start"|"progress"|"error", ...}
  exit: 0 ok, 1 IO error (e.g. EPIPE), 2 bad args, 3 unsupported OS, 4 truncated frame,
        5 Vision failure; 137 (SIGKILL, no stderr) at launch = quarantined → HELPER_BLOCKED
  stderr error events carry code: BAD_ARGS | UNSUPPORTED_OS | TRUNCATED_FRAME | VISION_FAILED | IO_ERROR
  --quality is required (no default); Phase 1 default from D1 (0005): balanced, masks 540×960
reelsmith-vision version   → {"name":"reelsmith-vision","version":"x.y.z","macos":"…"}
```
