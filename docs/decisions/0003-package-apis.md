# 0003: Package APIs for Phase 1

Status: accepted (Dec 7). Change only through the lead.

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
analyzeClip(req: {
  path: string;            // absolute, already resolved by mcp
  workDir: string;         // <REELSMITH_HOME>/.work/<analysisId> is created inside
  language?: string;       // 'auto' default
  onProgress?: ProgressFn;
  signal?: AbortSignal;
}): Promise<Result<Analysis, EngineError>>
personMaskPath(analysis: Analysis, workDir: string): string | undefined // FFV1 gray8 mkv when masks.person === 'ready'
```

Analysis always includes `media.frameRate` (from `chooseFrameRate`). Codes: `CLIP_NOT_FOUND`,
`CLIP_TOO_SHORT` (< 1 s), `CLIP_TOO_LONG` (> 180 s), `INPUT_CORRUPT`, `TOOL_MISSING`,
`MODEL_MISSING`, `HELPER_BLOCKED`, `FRAME_RATE_UNKNOWN`, `ABORTED`.

## `@reelsmith/encode`

```ts
checkToolchain(): Promise<Result<ToolchainInfo, EngineError>> // ffmpeg version, h264_videotoolbox, aac_at, loudnorm
openSourceFrames(req: {
  analysis: Analysis; timeline: Timeline; maskPath?: string; signal?: AbortSignal;
}): Result<FrameSource, EngineError>   // 1080×1920 RGBA, kept frames only, alpha = person mask (255 when no mask)
openReelEncoder(req: {
  plan: EditPlan; analysis: Analysis; timeline: Timeline; outPath: string;
  musicDir?: string; onProgress?: ProgressFn; signal?: AbortSignal;
}): Promise<Result<FrameSink, EngineError>> // writes outPath + '.part', verifies, renames on close
grabFrames(req: { path: string; atMs: readonly number[]; maxSize: number; signal?: AbortSignal })
  : Promise<Result<{ atMs: number; jpeg: Uint8Array }[], EngineError>>
```

## Frame ports (defined in `@reelsmith/render`, implemented by encode adapters via mcp wiring)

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

encode must not import render (and vice versa). encode exports structurally identical types; the
mcp container passes encode's objects where render expects its ports. TypeScript's structural
typing checks the match at the wiring site.

## `@reelsmith/render`

```ts
listStyles(): Promise<{ id: string; title: string; slots: unknown /* JSON Schema */ }[]>
validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>
createRenderer(deps: { stylesDir: string }): {
  render(req: { plan: EditPlan; analysis: Analysis; source: FrameSource; sink: FrameSink;
    onProgress?: ProgressFn; signal?: AbortSignal }): Promise<Result<RenderReport, EngineError>>;
}
```

## `@reelsmith/mcp`

Composition root only (`src/container.ts`): it is the one place that imports analyze, render,
encode and platform together. `createContainer({ mode: 'real' | 'fake' })`.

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
