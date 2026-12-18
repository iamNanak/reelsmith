# 0003: Package APIs

Status: accepted (Dec 7); revised Dec 8 to match the merged code; Phase 2 additions (P2-1 to P2-7,
P2-9) added from the merged code. Change only through the lead.

Before building anything, check the work board in [`../progress.md`](../progress.md).

Packages are built in parallel by separate agents, so each one codes against these signatures.
Shared types (`EditPlan`, `Analysis`, `Timeline`, `PlanIssue`, `Result`, `EngineError`, `FrameRate`,
`RenderReport`) come from `@reelsmith/schema`. Expected failures return `Result<T, EngineError>`;
exceptions are for bugs only. Every long call takes an `AbortSignal` and an optional progress
callback `(p: { stage: string; percent: number; note?: string }) => void`.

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
stillColour(colour: StreamColour): StillColour // JPEG-still colour: explicit matrix + range, HDR approximated
inputMatrix({ matrix?, height }): ColourMatrix // untagged: under 720 px tall → BT.601, else BT.709
toBt709Steps(matrix, deep): ColourStep[]; STILL_SCALE_FLAGS
```

Rules: `Command.env` REPLACES the child's whole environment (Node behaviour); to add one variable
pass `{ ...process.env, X }`. `writeFileAtomic` throws on disk-full, so callers check `freeBytes`
before large writes. Arguments are always an array, never a shell string. Child stdio is always
piped; nothing is inherited (stdout of the MCP server is the protocol).

**Revision (render speed step 4): `spawnFrames`.** `ProcessRunner` gains
`spawnFrames(cmd, { signal?, frameBytes, ahead? /* default 4 */ }): FrameReading`, where
`FrameReading` is `{ frames(): AsyncIterable<Uint8Array>; done(): Promise<Result<ProcessExit &
{ partialBytes: number }, ProcessError>> }`. A worker thread (the frame pump,
`adapters/frame-pump.worker.ts`, Node built-ins only) owns the child's stdout, cuts it into frames
of exactly `frameBytes`, each a fresh `ArrayBuffer` transferred to the caller (who may keep it),
and stays at most `ahead` frames ahead. Why: while the main event loop is blocked (compositing),
a child can write only one pipe buffer ahead (64 KB on macOS; one 1080×1920 RGBA frame is 8.3
MB), so ffmpeg sat idle. Kill escalation and `ProcessError` kinds are the same as `spawn()` and
are decided on the main thread; leaving the loop early aborts; after an abort the pump thread is
stopped only after the child's exit is reported, or after 5 s, when the child is first killed by
pid. `partialBytes > 0` means stdout ended mid-frame. Only encode's `openSourceFrames` uses it;
encode's port mirrors the shape. No `SharedArrayBuffer` (napi `ImageData` rejects it).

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
`native/vision/bin/reelsmith-vision`, then PATH. `pipelineVersion` is 2 (ids end in `-v2`). Codes:
`CLIP_NOT_FOUND`, `CLIP_TOO_SHORT` (< 1 s), `CLIP_TOO_LONG` (> 3 h; 180 s before 0016),
`CLIP_NO_VIDEO`, `INPUT_CORRUPT`, `TOOL_MISSING`, `MODEL_MISSING`, `TRANSCRIBE_FAILED`, `VAD_FAILED`,
`HELPER_BLOCKED`, `FRAME_RATE_UNKNOWN`, `ABORTED`.

### Person mask file (decision, Dec 8)

`person-mask.mkv`: FFV1, `gray` pixels, one frame per **video** frame on `media.frameRate` (when
audio runs past the video, the mask is shorter than `durationMs` × fps), **not cropped**, at the
source's display aspect (rotation applied), scaled so the longest side is at most 960 px. encode
scales it to the source's display size and then runs the same select/cover-fit graph as the video,
so mask and picture always line up. A mask more than one frame short is padded: up to 2 missing
frames repeat the last mask frame; beyond that the missing frames get alpha 255 and encode warns
`MASK_SHORT`.

### Phase 2: ONNX masks and face track (P2-1, `7e8844a`)

```ts
createNodeOnnxAdapters(opts?: { modelDirs?: readonly string[] /* default defaultModelDirs() */ })
  : Promise<{ masker: Masker; faces: FaceTracker }>
interface FaceTracker { track(req: FaceTrackRequest /* = MaskRequest */)
  : Promise<Result<'none' | 'ready' | 'unavailable', EngineError>> }
// AnalyzeDeps.faces?: FaceTracker  (left out → the analysis has no `faces` field)
MODEL_CATALOG: readonly ModelEntry[]  // whisper, Silero VAD, ONNX models: file, size, sha256, pinned URL, licence
SELFIE_SEGMENTATION_MODEL = 'mediapipe-selfie-segmentation'; FACE_DETECTION_MODEL = 'blazeface-short-range'
FACE_TRACK_FILE = 'face-track.json'
```

Runtime: `onnxruntime-node` 1.31.1 (MIT). The ONNX masker writes the same `person-mask.mkv` as the
Apple Vision masker (same file rules as above). The face tracker writes
`<workDir>/<id>/face-track.json` (`FaceTrackSchema`) and sets `analysis.faces`; `'none'` means no
face was seen and no file is written. A face-track failure never fails the analysis: it is a warning
and `faces: 'unavailable'` (only `ABORTED` fails). ONNX codes: `MODEL_MISSING`, `TOOL_MISSING`
(runtime cannot load), `MASK_FAILED`, `FACE_TRACK_FAILED`, `DISK_FULL`, `ABORTED`. A cached analysis
without a face track is redone when a face tracker is wired. Scripts:
`pnpm --filter @reelsmith/analyze models:fetch` (sha256-checked download into `models/`) and
`parity` (ONNX vs Vision IoU per frame). See [0005](0005-person-masks.md).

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
  makeShareCopy(req: { reelPath; sharePath; onProgress?; signal? })
    : Promise<Result<ShareCopyResult, EngineError>>; // under 28 MB, only for a bigger reel
}
```

`openSourceFrames` also takes `onWarning?: (w: { code; message }) => void`, called before the first
frame: `MASK_SHORT`, `MASK_NOT_FOUND`, `MASK_UNREADABLE` (render goes on without a mask),
`HDR_APPROXIMATE`. mcp copies these into `RenderReport.issues`. grabFrames codes: `GRAB_TOO_MANY` (>
8), `GRAB_TIME_INVALID`, `GRAB_SIZE_INVALID` (maxSize 16–4096), `GRAB_TOO_LARGE`, `CLIP_NOT_FOUND`,
`CLIP_NO_VIDEO`, `INPUT_CORRUPT`, `ABORTED`. `createNodeOutputFs(work?)` wraps platform's WorkFs
(platform has no `rename` yet).

Stills (`grabFrames`, and analyze's own stills) take the clip's colour matrix and range from its
tags through platform's `stillColour`, never ffmpeg's `auto`, so `look` shows the colours of the
reel (Mirage Step 1, [0010](0010-mirage-ideas.md)).

`makeShareCopy` (Mirage Step 4): a reel of 28,000,000 bytes or less answers `not-needed`. A bigger
one gets `<sharePath>.part`: the video re-encoded with the machine's encoder at the bitrate that fits
27.5 MB, the audio copied as mixed, checked like a reel and renamed. One retry at a lower bitrate if
the encoder overshoots. `skipped` carries a warning: `SHARE_COPY_TOO_LONG` (under 300 kbit/s,
about 7 minutes), `SHARE_COPY_TOO_BIG` or `SHARE_COPY_FAILED`. Only a cancel is an error
(`ABORTED`). The file size comes from ffprobe (`ProbeFacts.sizeBytes`). mcp names the copy
`<reel> share.mp4` and reports `ReelOutput.shareOutputPath`: the reel itself when it is small
enough, absent when no copy was made.

The caller picks a free output name (`nextFreeName`); encode never overwrites.

### Editor project export (`export_project`)

```ts
openOverlayEncoder(req: { analysis; timeline; outPath; canvas?; onProgress?; signal? })
  : Result<FrameSink, EngineError>;  // transparent RGBA in → ProRes 4444 + alpha .mov, no sound
projectFiles(req: ProjectRequest): { fcpxml: string; xmeml: string }  // pure text
interface ProjectRequest { name; source: { path; width; height; durationMs; hasAudio };
  rate: FrameRate; size: CanvasSize; segments: readonly TimelineSegment[];
  overlay?: { path }; captions: readonly { startMs; endMs; text }[] }
```

The overlay sink reads the reel's frame count from the same `frameSpans` as `openReelEncoder`,
encodes with `prores_ks` (FFmpeg's own LGPL encoder, profile 4444, `yuva444p10le`, BT.709 limited)
and checks the `.part` with `verifyOverlay` (ProRes, an alpha pixel format, canvas size, frames
±1) before the rename. `projectFiles` lays the cut out on the reel's grid with `frameSpans` too,
then writes FCPXML 1.10 (spans on the spine, overlay on lane 1, captions as switched-off Basic
Titles on lane 2) and xmeml 4 (spans on video track 1 linked to stereo sound, overlay on track 2).
The writers in `src/domain/interchange/` are ported from MakeMyClip/editor (MIT, notice in that
folder's `LICENSE`, "Modified for Reelsmith" in each ported file).

### Phase 2: canvases, grades, sound effects (P2-3, `aca120b`)

```ts
// EncodeDeps.assets?: AssetLibrary   (default: the bundled CC0 packages/encode/assets)
// openSourceFrames:  + canvas?: Canvas; grade?: Grade   (grade on the footage only)
// openReelEncoder:   + canvas?: Canvas; sfx?: readonly Sfx[]; sfxLevels?; onWarning?: (w: AudioWarning) => void
// encodeSourceReel:  + canvas?; grade?; sfx?; sfxLevels?; onWarning?
interface AssetLibrary {
  lutPath(lutId: string): Result<string, AssetError>;      // LUT_UNKNOWN | LUT_MISSING | ASSETS_UNREADABLE
  sound(trackId: string): Result<SoundAsset, AssetError>;  // { path, category?, mixPeakDb? }; SFX_* errors
}
interface AudioWarning { code: AssetErrorCode | 'SFX_CUT'; message: string }
createFolderAssetLibrary(dir = BUNDLED_ASSETS_DIR): AssetLibrary
```

`canvas` defaults to 9:16, so 9:16 commands are unchanged; sizes come only from schema's
`canvasSize()`, and `verifyOutput` checks the canvas size. A grade is `lut3d` (tetrahedral) in
planar RGB, blended over the source at `strength`; an unknown `lutId` is an error (`LUT_UNKNOWN`).
Grade ranges (schema `gradeRangeTimes`) are placed on output frames and laid over the base as
`lut3d` + `colorchannelmixer` (alpha = strength) + `fade` + `overlay`, each with an `enable`
window, so frames outside a range keep their colour (within ±1 from the RGB round trip).
Sound effects are placed with `toOutputMs`, mixed after ducking (they duck nothing), and go through
the same two-pass loudness (−14 LUFS, ≤ −1 dBTP); an unknown, missing or cut sound is a warning, not
an error. Each sound is levelled against the clip's voice by perceived loudness (Ghost Editor's
steps): its K-weighted loudness over its active part (`activeLufs` in the index, the 10 ms windows
within 20 dB of its loudest) sits its role's step under the voice's short-term (3 s) loudness
around it, ui (click, tick, pop, ding) −14 LU, whoosh (whoosh, swoosh, riser) −12, impact −8, all
moved by `LOUDNESS_CALIBRATION_DB` (−0.65) so the average matches the approved peak-matched mix;
`sfxLevels` changes the steps. No hit's peak passes the voice's p95 peak (50 ms windows over kept
words). In a pause the words' overall loudness stands in; with no voice, −20 LUFS and −6 dBFS. The
plan's `gainDb` is a trim on its default: −6 plays at the role's level, −9 three dB under it. Bundled assets: LUTs
`neutral`, `warm`, `contrast` (`assets:generate`); 39 CC0 recordings in whoosh, swoosh, impact,
pop, riser, ui-click, tick and ding (`sfx:import`, from Barty-Bart/motion-graphics' Kenney and
Freesound CC0 kit; proof per file in `assets/sfx/PROVENANCE.md`), plus the old ids `whoosh`,
`click`, `pop`, `ding` as aliases of `whoosh-1`, `click-1`, `pop-1`, `ding-1`.

### Voice clean-up and censor

```ts
// openReelEncoder: + voice?: VoiceSpec
interface VoiceSpec {
  enhance?: 'light' | 'standard' | 'strong'; // absent = off
  censor?: { mode: 'bleep' | 'mute'; ranges: readonly TimeRange[] /* SOURCE ms */ };
}
```

The cut speech goes through `highpass` → `afftdn` (`tn=1`; its 1200-sample latency at 48 kHz is
taken back out with `apad` + `atrim` + `asetpts`, so the sample count and lip sync stay exact) →
`equalizer` (+1.5…+3 dB at 3 kHz) → `acompressor` (ratio 1.5…2.5, attack 20 ms, release 250 ms,
knee 4) → `deesser` (last, because compression lifts the quieter "s" sounds) → `volume`
(`makeupDb`), then the censor gate, before the mix. `levelVoice` sets `makeupDb` from two
audio-only passes (the voice alone, without and with the clean-up), so the voice keeps its own
loudness and the music balance and ducking match a render without it; loudness is then the
usual two-pass −14 LUFS. Censor ranges are mapped onto the kept spans (30 ms padding each side)
and hidden by one per-sample `aeval` gate with 5 ms ramps; `bleep` fills the hole with a 1 kHz
tone at −20 dBFS peak. Every filter is LGPL and listed in
`REQUIRED_FILTERS`.

### Music catalogue, fetched on demand (P2-14)

```ts
createFolderMusicLibrary({ musicDir, indexPath? }): MusicLibrary
interface MusicLibrary {
  catalog(): Result<MusicCatalog, EngineError>;      // MUSIC_INDEX_UNREADABLE
  list(): Result<MusicTrackStatus[], EngineError>;   // { track, installed, path } per track
  trackPath(trackId): Result<string, EngineError>;   // MUSIC_TRACK_NOT_FOUND (did-you-mean) | ASSET_NOT_INSTALLED
}
readMusicCatalog(indexPath?): Result<MusicCatalog, EngineError>
musicAssetManifest(catalog): AssetManifest   // the asset store's `music` kind, ids music:<trackId>
createMusicFinisher({ catalog, tools? }): AssetFinisher
musicInstallCall(ids): string       // 'install_assets {"ids":["music:<id>"]}'
```

`assets/music/index.json` (zod-checked) lists CC0 tracks only: page, licence proof, direct URL, a
pinned Wayback `id_` mirror, the original's sha256 and size, moods, bpm (clone's tempo estimate)
with half/double alternatives and a confidence, and a cut (start, loop count, fades). No audio is
committed. Music is one kind of the shared asset store (P2-15, `@reelsmith/platform`): the store
downloads each original (the source URL, then the mirror) into `<assets>/music/originals/`,
resumable and sha256-checked, and the music finisher then cuts it, applies one gain to −18 LUFS
(stopping early at −1.5 dBTP) and writes 48 kHz 16-bit FLAC (ffmpeg's own encoder, in every
build) to `<assets>/music/<id>.flac`. The result is checked by length and loudness, never by
bytes; `<id>.json` is written last, and a track is installed only when that receipt names the
catalogue's sha256. `<assets>` is REELSMITH_ASSETS_DIR, else the per-OS assets folder. Users
install tracks with the `install_assets` MCP tool; `music:fetch [ids…|--all]` (no ids: lists) is
the same store for developers.

### Draft windows and the audio master (decision 0017)

```ts
// Encode (createEncode) gains:
openDraftEncoder(req: DraftEncoderRequest): Promise<Result<DraftSink, EngineError>>;
//   { outPath, canvas?, rate, frameCount, scale: 0.25 | 0.5 | 1, signal? } → a FrameSink with `mime`
renderReelAudio(req: ReelAudioRequest): Promise<Result<ReelAudioMaster, EngineError>>;
//   → { outputPath, mime: AUDIO_MASTER_MIME, primingSamples, sampleRate: 48000 }
openClipFrames(signal?, options?: { maxSkipFrames?: number }): ClipFrames; // Infinity: decode forward
draftSize(size, scale), draftMime(encoder)   // 'video/mp4; codecs="avc1.64002A"' on VideoToolbox
```

`FrameSource.frames(only?)`: with `only` (ascending output frame numbers) the source seeks every
input to 0.5 s before the window, keeps grid frames by `pts`, shifts the crop path, fill path
and LUT ranges by the window start and delivers just those frames, byte-equal to the same frames
of the full run; without it the ffmpeg arguments are unchanged. The draft encoder writes a
silent, downscaled (`flags=area`), fragmented MP4 (`frag_keyframe+empty_moov+default_base_moof`,
keyframe each second, no B-frames) with the OS encoder (OpenH264 where there is none); no output
checks. `renderReelAudio` writes the final reel's mixed, levelled audio as a fragmented m4a; it
has no edit list, so `primingSamples` (2112 for `aac_at`, 1024 for `aac`) tells the player how
much to skip. Probe and colour sampling are memoised per `Encode`.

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
  frames(only?: readonly number[]): AsyncIterable<RgbaFrame>; // only: a draft window (0017)
  // Every frame's reframe crop before streaming (render places captions and cues from it);
  // undefined or absent for the centre crop. Encode's source implements it.
  crops?(): Promise<readonly FrameCrop[] | undefined>;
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

`render` never closes the sink on failure; it calls `sink.abort()` and returns the error. It renders
`source.frameCount` frames (encode's count), not the timeline length. Codes: `STYLE_UNKNOWN` (with
did-you-mean), `TEMPLATE_INVALID`, `FONT_MISSING`, `SOURCE_SHORT` (source more than 1 frame short),
`ENCODE_FAILED` (a sink rejection with no code), `ABORTED`, plus plan-issue codes such as
`FEATURED_WORD_CUT` (the first error's code). Report warnings: `MASK_UNAVAILABLE`,
`CAPTION_GLYPH_MISSING`.

**Rejection shape across packages:** `FrameSource.frames()` and `FrameSink.write()` reject with an
`Error` that carries `error: EngineError` (encode's `EncodeFailure`). render reads that shape
without importing encode, and keeps the code.

**Style fonts:** a style's `fonts/<fName>.ttf|otf` is loaded for the matching Lottie font name.
A style's `captions.json` (optional) sets its caption look in design pixels; each canvas scales
it (P1-A1). Without the file the default look is used (88 px, white, yellow highlight). Bad files
fail early with `CAPTIONS_INVALID` / `FONT_MISSING`, and `listStyles` lists the style with a
`problem`. Lottie slot text may shrink to fit `sz[0]` or `x-reelsmith.fitWidthPx` (never grow);
too wide at the floor gives the warning `CUE_TEXT_OVERFLOW`. encode's `MASK_SHORT` now counts only
frames the video really has; kept frames past the video's end hold its last picture. Fonts are bundled (Noto Sans Bold, Noto Sans Devanagari Bold,
Noto Emoji; OFL) in `packages/render/assets/fonts/`; system fonts are never used.

### Phase 2: canvases, registries, camera and visuals (P2-2, `3fce26d`)

```ts
interface RendererDeps {
  stylesDir: string; fontsDir?: string;
  visualFrames?: VisualFrameFn;  // viz's frame function; without it plan.visuals are skipped (VISUALS_UNAVAILABLE)
  images?: ImageSource;          // images that display lists refer to; default: pictures on disk by absolute path (JPEG/PNG/WebP)
}
interface RenderRequest {
  plan; analysis; source: FrameSource /* already at this canvas's size */; sink: FrameSink;
  canvas?: Canvas;               // the plan's first when absent; not in the plan → CANVAS_NOT_IN_PLAN
  faceTrackPath?: string;        // analyze's face-track.json, for camera moves aimed at the face
  onProgress?; signal?;
}
createStyleRegistry(sources: StyleSource[]): StyleRegistry  // StyleSource + summaries(): { id, title, slots }[]
createFsStyleSource({ stylesDir }): StyleSource
createValidateStyleSlots({ styles, validator }); createAjvSlotValidator()
// Display-list types (DisplayItem, DisplayRect, DisplayPath, DisplayText, DisplayImage, Theme, …)
// and VisualFrameFn are render's own port; viz exports the same shapes.
```

`FsImageSourceOptions.emoji?: { dir, fileFor(code) }` lets the default image source decode
`emoji:<code>` refs from the emoji folder; a missing file is a miss and misses are never cached, so
installing the pack mid-session works.

Sizes come only from `canvasSize()`; safe zones and the minimum text size scale with the frame, and
the design safe box is fitted into each canvas. A wrong-size source frame fails
`SOURCE_SIZE_MISMATCH`. 9:16 output is byte-identical to Phase 1. Camera moves (`punch-in`, eased
`zoom`) move the footage and the speaker cut-out together; captions and graphics stay fixed.
`target: 'face'` reads the face track (smoothed), else the frame centre with a `FACE_TRACK_MISSING`
warning (`FACE_TRACK_UNREADABLE` when the file is bad). The visual pass paints display lists (rects,
SVG paths with trim, text, images, theme tokens or `#rrggbbaa`, opacity). Styles, slot binders and
SkSL effects (`EFFECT_UNKNOWN`, `EFFECT_INVALID`) are registries. New visual codes:
`VISUALS_UNAVAILABLE`, `VISUAL_WORDS_CUT`, `VISUAL_THEME_UNKNOWN`, `VISUAL_IMAGE_MISSING`.
(`CAPTION_WORD_SPLIT` and `CAPTION_RTL_UNSUPPORTED` come from the Phase 1 caption work, `9c24d37`
and `f25d6e6`.)

### Split screen (Mirage Step 6)

```ts
// schema
splitRow(size: CanvasSize, captionTop?: number): number | undefined  // 960 on 9:16, 540 on 1:1; else undefined
splitActiveRange(window: TimeRange, exitByMs?: number): TimeRange    // exactly the words, cut by the next visual
SPLIT_SEAM_PX = 4
// render Surface port
interface FrameBand { srcY: number; destY: number; height: number }
drawFrameBand(frame: RgbaFrame, band: FrameBand): void  // footage rows, opaque, unscaled; throws if the band does not fit
```

A visual with `layout: 'split'` takes the top half; the footage pass clears the surface and copies
a band of rows into the bottom half, aimed at the median face (25% down the band). The speaker,
behind-speaker visual and cue passes skip split frames. Report warnings: `SPLIT_CANVAS_FALLBACK`
(no split on this canvas, shown full-screen), `SPLIT_PANEL_EMPTY` (a split frame with nothing in the
top half), `CUE_IN_SPLIT` (a cue hidden by the split; `cueEvents` leave those frames out) and
`FACE_TRACK_MISSING` (the band aims at the centre).

**Revision (Phase 3B): `fit: 'contain'`.** An `image` display item with `fit: 'contain'` is drawn whole,
centred in its box at its own aspect ratio (`domain/contain-rect.ts`), alpha kept; `cover` is unchanged and
an absent `fit` draws as before.

### Phase 2: font library (P2-9, `c0805c0`)

```ts
createFontLibrary(deps: { stylesDir: string; fontsDir?: string }): FontLibrary
interface FontLibrary {
  families(styleId?: string): Promise<Result<FontFamilyInfo[], EngineError>>;            // FONT_INDEX_INVALID
  resolve(req: FontRequest & { styleId?: string }): Promise<Result<ResolvedFont, EngineError>>; // FONT_UNKNOWN + did-you-mean
}
```

36 OFL/Apache-2.0 families, 80 static faces in `assets/fonts/library/` (each with its licence,
pinned source and sha256 in `SOURCES.md`, listed in `library/index.json`). Every render registers
them in CanvasKit under their real family names after the style's own `fonts/` families (which win),
with the Noto chain behind every family. `resolve` gives the nearest bundled weight, so CanvasKit
never fakes one. Static files only: CanvasKit 0.42 draws a variable font's weight only with
`fontVariations`, which Skottie cannot pass. `FontProvider` gains `libraryIndex()` and
`libraryFont()` (`FONT_MISSING`).

### Graphics-only render (`export_project`'s overlay)

`RenderRequest.graphicsOnly?: boolean` (a render-time option, not a plan field) draws the same
passes onto `RenderDeps.createGraphicsSurface` (`createNapiGraphicsSurface`): footage clears to
transparent, the speaker cut-out erases what lies behind the person (destination-out by the mask),
every layer blends over, and `read()` returns unpremultiplied RGBA with alpha. Without the factory
a graphics-only render fails `GRAPHICS_ONLY_UNAVAILABLE` before drawing. The reel's social look
rides along: emoji pops draw as usual, and of the cut transitions only the flashes go on the
overlay, as a wash under the graphics (`Surface.drawWash`); blur, push, zoom-through and glitch move
the footage itself, so they and auto colour stay in the cut on track 1.

### Subtitle export

```ts
subtitlesFor(req: SubtitlesRequest): Result<readonly SubtitleCue[], EngineError>
interface SubtitlesRequest { plan: EditPlan; analysis: Analysis; frameRate: FrameRate /* report.frameRate */; durationMs: number /* report.durationMs */ }
interface SubtitleCue { startMs: number; endMs: number; lines: readonly string[] }  // output ms
formatSrt(cues: readonly SubtitleCue[]): string; formatVtt(cues: readonly SubtitleCue[]): string
translationSubtitlesFor(req: SubtitlesRequest): Result<TranslationSubtitles, EngineError>
interface TranslationSubtitles { lang: string; cues: readonly SubtitleCue[]; warnings: readonly PlanIssue[] }
```

Pure text work on the kept words after cuts, overrides and the caption dictionary. Limits: 2 lines
of 42 graphemes, 7 s per cue at most, 833 ms at least (grown into silence only); cue starts are
frame-snapped like `captionEvents`; text is never upper-cased; whitespace in a word is collapsed;
cues are built even when `captions.enabled` is false. A plan that keeps no speech fails
`SUBTITLES_EMPTY`.

Bilingual (`captions.translation`): `translationSubtitlesFor` makes one cue per segment that keeps
a word (fully cut segments and gaps get none), timed like the spoken cues, wrapped at 42 graphemes,
never split by time; a segment over 7 s or two lines gets a `SUBTITLE_CUE_LONG` warning and is
written whole. `SUBTITLES_NO_TRANSLATION` without a translation. Whenever the plan has a
translation (`show` does not matter), `subtitlesFor` breaks spoken cues at its segment boundaries
so both files line up; without one its cues are unchanged.

**Revision (social look): transitions, emoji pass, auto colour.** `RenderRequest` gains
`transitions?: 'none' | 'auto' | TransitionKind` (`flash-white`, `flash-black`, `blur`, `push`,
`zoom-through`, `glitch`) and `emojis?: EmojiPopSpec[]`; `RendererDeps.emojis?: { frames, dir,
fileFor }`. Transitions change only the pixels of the ±160 ms around a hard cut (auto: at most one
per 6 s, none within 1.5 s of either end), so audio and speech are untouched. The emoji pass draws
after the front cues and before the captions and warns `EMOJI_NO_ROOM`, `EMOJI_PACK_MISSING` or
`EMOJI_FACE_UNKNOWN`. encode: `SourceFramesRequest.autoColour?: { strength }` samples up to 24
keyframes and adds a partial grey-world white balance, exposure, gentle contrast and saturation as
`colorchannelmixer` + `curves` (LGPL) before the grade; without it the graph is unchanged.

**Draft range (decision 0017).** `RenderRequest.frames?: { indices: readonly number[] }`
(ascending, unique) draws only those output frames, byte-equal to the full render's: `renderRange`
first warms what a sequential render would have seen (each overlapping caption page's first
scrim frame, the earliest B-roll group image, each video visual's first frame), then draws.
B-roll fit backdrops blur the image at `floor(k/4)·4`, so the order of frames never matters.

## `@reelsmith/viz` (P2-4, `63d02cc`, `ffd8a65`)

```ts
visualFrame(req: { visual: VizSpec; theme: VizTheme; size: CanvasSize; atMs: number /* output ms */ }
  & MotionTiming): DisplayList
validateVisual(visual: VizSpec, opts?: { size?: CanvasSize /* default 9:16, the tightest */ }): VizIssue[] // = PlanIssue[]
listTemplates(): readonly VisualTemplate[]  // { id, summary, layouts, slots (zod), example, validate, frame }
findVisualMoments(transcript: readonly MomentWord[]): VisualMoment[]
// VisualMoment: { startWord, endWord, kind, template, text, reason, numbers?, places? }
// MomentKind: steps | years | change | comparison | route | percent | multiplier | number | place
visualActiveRange(...); ENTRY_MS = 400; EXIT_MS = 300; LEAD_MS = 200; HOLD_MS = 800
DEFAULT_VIZ_FONTS = { display: Inter 800, body: Inter 600 }; safeBox(...); formatForSpeech(...)
```

Pure: viz returns display lists in output canvas pixels and never draws; render depends on viz,
never the reverse. Eight templates self-register from their folders: `before-after`,
`comparison-bars`, `line-reveal`, `map-highlight`, `progress-ring`, `stat-counter`, `steps-list`,
`timeline`. Each has an example, a test and a contract test on all five canvases and every layout it
supports (text ≥ 4% of the frame, safe area, colours, purity, 300–500 ms ease-out entry, fade-out).
`findVisualMoments` uses plain heuristics with spoken-number parsing and never invents numbers.
Dependencies: d3-scale, d3-shape, d3-interpolate, d3-ease, d3-geo, topojson-client, world-atlas
(ISC/BSD-3-Clause).
A ninth template, `photo` (picture B-roll), fills the frame or the split's top half with a picture
(`data.image`, an absolute path) and a constant-speed Ken Burns move. Display-list images take an
optional `cover: { zoom, x, y }` crop, which render draws without stretching; full-bleed pictures
are exempt from the safe-area and caption checks, like the full-screen card's backdrop.

**Revision (social look): emoji pops.** `pickEmojiPops(words, { minGapMs?, overrides? })` picks
pops from a curated keyword table (English plus common Hinglish, 38 emojis, strong ones first,
then emphasised words), at least `EMOJI_MIN_GAP_MS = 5000` apart; an override pins or drops a word.
`emojiPopFrame(req)` is the pop template (scale overshoot in 220 ms, hold, 260 ms fade; 1.4 s in
all, cut short by the next pop): a `DisplayList` with one image `emoji:<code>` above the caption page
on screen, off the grown face box, or `{ items: [], noRoom: true }`. Glyphs are Noto Emoji PNGs
(Apache-2.0) installed through the asset store (`emojiAssetManifest()`, id `emoji:noto`).

**Revision (Phase 3A, icons): `findIcons`.** `findIcons(query, limit = 6): { icons: IconMatch[]; emojis: string[] }`
(`IconMatch = { name, glyph: 'icon:<name>', tags }`, first 5 tags) scores Lucide names and tags against the
query words, skipping glue words (except `time` and `work`) and words under 2 characters. Picks come
from the curated emoji-row to icon table; emoji-row synonyms (`paisa` gives `money cash ...`) are used
only when a word matches no icon. A phrase mixes the best icons of each word, and results use current
Lucide names (an alias gives its current name). `emojis` are up to 3 `emoji:<char>` from rows whose
words or name match.
Also exported: `glyphSlot` (zod: `icon:<name>` or `emoji:<char or hex>` to a `Glyph`), `parseGlyph(value)`
and `glyphItems(glyph, { box, color, opacity? })` (icon paths, or one square emoji image);
`entranceSlot` and `ENTRANCE_NAMES` (`data.entrance`; a split never plays it, `ENTRANCE_ON_SPLIT`
warns); `DisplayStroke.join` (`miter` | `round` | `bevel`, painter default miter).

**Revision (Phase 3B, object pictures and `scene`).** `pictureSlot` (zod: an absolute `.png`/`.jpg`/`.webp`
path, `icon:<name>` or `emoji:<…>` to a `Picture`) and `pictureItems(picture, place)` (a file as one image item
drawn whole, or `glyphItems`) are exported; `versus` sides, `comparison-bars` items and `short-list` items
(`string | { text, image? }`) take an `image`. No room: the pictures are dropped, the frame is laid out as
without them and `PICTURES_DROPPED` warns. `DisplayImage` gains `fit?: 'contain'`, so a picture without
alpha is never stretched or cropped. `VisualTemplate`/`TemplateSpec` gain an optional
`anchorChecks(data, anchor)`, called by `validateVisual` for rules that need the words. A new template,
`scene` (`full-screen`, `split`): up to 6 pieces (icon, emoji, text, number, arrow, line) on a 3x3 grid, placed
on a cell or `nextTo` another piece, appearing on `atWord`, with arrows and lines that draw on; its codes are
`PIECE_*`, `PIECES_OVERLAP` (two pieces on one cell), `TEXT_TOO_LONG`, `TOO_DENSE` (more than 6 pieces,
arrows and lines included) and the warning `CONNECTOR_TOO_SHORT`. All of it is optional: a visual without the new
fields draws as before.

## `@reelsmith/clone` (P2-5, `55cdbc8`)

```ts
createCloner(deps: CloneDeps): {
  learnStyle(req: { files: readonly string[] /* 3–5 local reels */; name: string; id: string;
    signal?: AbortSignal }): Promise<Result<LearnedStyle, readonly PlanIssue[]>>;
}
// LearnedStyle: { profile: StyleProfile; warnings: readonly PlanIssue[]; reels: readonly ReelSummary[] }
// ReelSummary: { path, durationMs, cuts, cutsPerMinute, captionFrames, bpm? }
// CloneDeps: { probe, scenes, frames, audio, captionText: CaptionTextReader /* optional OCR */, settings? }
createNodeCloneDeps(opts?: { settings? }): Promise<CloneDeps>   // FFmpeg through @reelsmith/platform
createUnavailableCaptionText()                                   // the bundled reader: 'unavailable'
```

Cut pace from FFmpeg per-frame scene scores and a local-peak detector; caption position from a
pure-TS text-band heuristic (case is `mixed` unless an OCR reader is given); tempo from a pure-TS
onset envelope and autocorrelation. Request checks: `NO_FILES`, `TOO_MANY_FILES` (> 10),
`URL_NOT_SUPPORTED` (nothing is downloaded), `DUPLICATE_FILE`, `INVALID_PROFILE`, and `FEW_REELS` /
`MANY_REELS` warnings. `TOOL_MISSING` and `ABORTED` stop the whole run. No third-party dependencies.

## `@reelsmith/edit` (P2-6, `058906c`)

```ts
interface EditCommand {
  readonly description: string;                        // plain words, e.g. "Removed cut cut-3"
  apply(plan: EditPlan): Result<EditPlan, PlanIssue[]>;
  undo(plan: EditPlan): Result<EditPlan, PlanIssue[]>;
}
type EditStep = (plan: EditPlan) => Result<EditCommand, PlanIssue[]>;
// Factories (plan, options) → Result<EditCommand, PlanIssue[]>, addressed by id:
//   addCut removeCut retimeCut · setCaptionsEnabled setCaptionEmphasis setCaptionOverride
//   clearCaptionOverride setCaptionReplace clearCaptionReplace (by `from`) · swapStyle setStyleSlot clearStyleSlot · addVisual removeVisual
//   setCaptionTranslations setCaptionTranslation clearCaptionTranslation (by `startWord`)
//   clearCaptionTranslations setCaptionTranslationShow (0012) ·
//   updateVisual · addCameraMove removeCameraMove · setMusic clearMusic addSfx removeSfx ·
//   setGrade clearGrade setCanvases
buildComposite(plan, edit: CompositeEdit): Result<EditCommand, PlanIssue[]>  // several commands, one undo step
compositeCommand(description, commands): EditCommand; prepareEdit(plan, sliceEdit)
class EditHistory {
  constructor(plan: EditPlan, opts?: { analysis?: Analysis });
  readonly plan: EditPlan; readonly canUndo: boolean; readonly canRedo: boolean;
  entries(): HistoryEntry[];                           // { description, undone }
  apply(cmd: EditCommand): Result<EditOutcome, PlanIssue[]>;  // EditOutcome: { plan, description, issues }
  undo(): Result<EditOutcome, PlanIssue[]>;            // NOTHING_TO_UNDO
  redo(): Result<EditOutcome, PlanIssue[]>;            // NOTHING_TO_REDO
}
```

Both directions are pure and every result goes through `parseEditPlan` and the plan checks. With an
analysis, `EditHistory` also runs `checkPlanAgainstAnalysis`: errors reject the edit, warnings come
back on the outcome. A shared contract test runs on every factory.

## `@reelsmith/mcp`

Composition root only (`src/container.ts`): it is the one place that imports analyze, render, encode
and platform together.
`createContainer({ mode: 'real' | 'fake', env?, homeDir?, logStream?, overrides?, fakeStepMs?, findBinary? }): Promise<Result<Container, EngineError>>`
(async: real mode looks up binaries and checks ffmpeg). Exports `createServer`,
`createUnavailableServer`, `TOOL_NAMES` and `readConfig`. Fake mode stays the default for tool
tests. Real mode never crashes on a missing tool: ffmpeg missing or unfit → every tool answers
`TOOL_MISSING` with the install hint; whisper or a model missing → only `analyze` fails
(`TOOL_MISSING` / `MODEL_MISSING`); Vision helper missing → a logged warning. Styles come from
`REELSMITH_STYLES_DIR`, else the repo's `styles/` (never from test fixtures). The finished
`RenderReport` is kept in the job record, not next to the MP4. mcp resolves music track ids to files
(encode's music catalogue: a track that is not installed warns in `plan_edit` and fails `render`
with `ASSET_NOT_INSTALLED` and the fetch command).

**Revision (Phase 3B).** The visual image-path checks (`VISUAL_IMAGE_PATH` and the file-exists checks) skip
`icon:` and `emoji:` references: a glyph in an `image` field is not a file (`domain/visual-issues.ts`).
`list_assets` lists templates from viz's catalog, so `scene` appears without a hand-written line.

### Clip finder (`claude/shorts`)

Tools `find_clips`, `clip_frames`, `update_clips`, `clip_to_plan` and the `clip_copy` prompt; job
kind `shots` (prefix `hj`). Optional ports: `ShotScanner` (wraps analyze's `createShotScanner`,
stays out of `ENGINE_PORTS`) and `ClipStore` (`clips.json`, `clip-plans.json`, cover images,
`PATH_OUTSIDE_HOME`). Errors: `NO_SPEECH`, `CLIPS_NOT_FOUND`, `CLIP_ID_UNKNOWN`, `STYLE_NOT_FOUND`;
a failed cover is a `COVER_FAILED` warning on the render job (`JobResult.coverPath` on success).
analyze adds `createShotScanner({ detector, stills, store, describer? })`,
`createNodeShotScanner()`, `SHOTS_FILE`, `KEYFRAMES_DIR` and the `SceneDescriber` port (no adapter
ships; an on-device captioner can plug in later).

### Video from a link (decision 0018)

Tool `download_video { url, from?, to? }`: a YouTube link (watch, `youtu.be`, shorts, live, embed)
→ the video saved as `<home>/sources/youtube/<id>[ from-to].mp4` with `<file>.mp4.json` beside it,
through the `VideoFetcher` port (the user's own yt-dlp, found by `findBinary`; ffmpeg and deno
optional; never cookies) and the `SourceStore` port. Job kind `download` (prefix `dl`), key
`download:<id>:<from>-<to>`, always the link's ID (a probe for another ID is `DOWNLOAD_FAILED`).
Downloads share the engine queue and lock with the other jobs. Inside the tool call, in order: the
link, the probe, the range, the saved-file lookup (a saved file whose sidecar has the same
`videoId` answers at once with no job), then the disk check; the remaining wait is the tool's wait
minus that time. Temp folders untouched for 7 days are removed at submit. A range download shows
0% "Downloading" until it finishes. Cancel stops yt-dlp, but its child ffmpeg may finish its part,
and a cancel in the few-millisecond window before the move into `sources/` can still save the file.
Reply: flat `path`, `videoId`, `title`, `channel`, `durationMs`, `licence`, `range`, `warnings`
(text starts `path:`); `job_status` nests them under `download.*` and its text says `saved:`. The
Studio shows a Reconnect button after a lost stream. Errors: `LINK_INVALID`, `LINK_UNSUPPORTED`, `LINK_NOT_A_VIDEO`,
`LINK_RANGE_INVALID`, `LINK_TOO_LONG`, `LINK_RANGE_NEEDS_FFMPEG`, `LINK_LIVE`, `LINK_PRIVATE`,
`LINK_MEMBERS_ONLY`, `LINK_SIGN_IN`, `LINK_GEO_BLOCKED`, `LINK_UNAVAILABLE`, `LINK_NO_DURATION`,
`LINK_BOT_CHECK`, `LINK_NETWORK`, `DOWNLOADER_MISSING`, `DOWNLOADER_OUTDATED`, `DISK_FULL`,
`DOWNLOAD_INCOMPLETE`, `DOWNLOAD_FAILED`; warnings `LINK_LOW_QUALITY`, `LINK_CREDIT`.

### Phase 2 wiring and tools (P2-7, `2be1695`)

Tools (`TOOL_NAMES`): `analyze`, `plan_edit`, `render`, `job_status`, `look`, plus `list_assets`,
`find_visual_moments`, `find_icon`, `clone_style`, `revise`, `undo`, `redo`, and later `export_subtitles`,
`export_project`, `brand_vocabulary` and `render_draft`.

- `render` writes one file per canvas in `plan.canvases` (`take1 16x9.mp4`); 9:16 keeps its Phase 1
  name and decodes to the same frames and audio as before. `look` takes `canvas`.
- `analyze`: ONNX face track on every OS; person masks from Apple Vision on macOS, ONNX on other
  systems and on macOS when the Vision helper is missing (`TOOL_MISSING` falls back). Missing ONNX
  models warn with the `models:fetch` command; they never stop an analysis.
- render gets the face track, viz visual frames and the style registry; encode gets the grade and
  sound effects. Render and encode warnings land on the job.
- `plan_edit` no longer answers `CANVAS_NOT_YET` / `FEATURE_NOT_YET`; it validates visuals with viz
  and gives did-you-mean hints for LUT, SFX and style-profile ids.
- `find_visual_moments`: analysisId → viz moments with the suggested templates.
- `find_icon`: plain words → up to 6 Lucide icons (`icon:<name>`, first 5 tags) and up to 3 emoji (`emoji:<char>`) from viz `findIcons`; a pure quick lookup (no port, no job).
- `find_broll` / `get_broll` (quick calls, 38 s deadline): lines worth a picture (names and concrete
  things, never the hook's first 2 s, 4 s apart; with a planId after its cuts, clear of its visuals
  and featured cues, with `captions.replace` spellings; the agent's own searches and `get_broll`'s
  picks slide up to 8 words to clear featured cues by 600 ms and other visuals by 2 s), pictures from the user's folder (`REELSMITH_BROLL_DIR`) then
  CC0/public-domain Openverse ones through the `BrollLibrary` port; `get_broll` downloads into
  `<assets>/broll` with a provenance record and returns `photo` visuals and `add_visual` commands.
  `plan_edit` now errors on a visual image that is not an absolute path (`VISUAL_IMAGE_PATH`) or
  not on disk (`VISUAL_IMAGE_MISSING`) instead of warning `VISUAL_IMAGE_NOT_YET`.
- B-roll director: `plan_broll` (analysisId, planId?, cadence?, routes?) → a saved plan
  `bp-<hash>` (`WorkStore.saveBrollPlan` / `loadBrollPlan`, `BROLL_PLAN_NOT_FOUND`); pure domain
  in `director-*.ts` and `broll-rhythm.ts`. `source_broll` (planBrollId, approve[{ id, alt?,
  url?, data?, chat? }]) → validated visuals and `add_visual` commands, receipt cards through
  the `ReceiptSource` port (`RECEIPT_BAD_URL`, `RECEIPT_NOT_PUBLIC`, `RECEIPT_NEEDS_TOKEN`,
  `RECEIPT_ROBOTS`, `RECEIPT_UNREACHABLE`, `RECEIPT_NO_TEXT`), picture candidates through
  `BrollLibrary`; `BROLL_BEAT_UNKNOWN` for a beat not in the plan. `check_broll` (planId,
  jobId?) → rhythm issues, `COVER_SHOWS_SPEAKER`, `OVERLAY_NEAR_FACE` (render's
  `VISUAL_LAYOUT_FALLBACK`), and a contact sheet through `FrameGrabber`. A `BrollGenerator`
  port exists with a fake only (off). Services gain `receipts` and `generator`.
- Footage mining: `BrollLibrary.footage?` (waitMs) → `FootageReport` (files with `FootageShot`s,
  pending, problems), the folder's videos cut into shots by `footage-index.adapter.ts` (cache in
  `<assets>/footage`). `source_broll` gives picture beats fresh shots as muted `video` visuals
  when there are any. `find_footage` (file?, lengthMs?, previews) lists them
  (`FOOTAGE_OFF`, `FOOTAGE_UNKNOWN`). `@reelsmith/analyze` exports `sceneDetectArgs` and
  `parseSceneChanges`. Shots carry `crop`, `onWhite`, `scale`, `soft` and `sourceUrl`; the viz
  `video` template takes optional `crop {top, bottom}`, `onWhite` and `sourceUrl`; a render with
  footage writes `<reel> credits.txt`. `BrollLibrary.findText?` reads burned-in text at a
  picked window's first, middle and last frames: the crop moves or tightens to clear it (55%
  height, upscale limit kept) or the window is dropped for the next shot; title cards keep theirs.
- `export_subtitles`: jobId of a finished render (+ `formats` `srt`/`vtt`, default `srt`) → the
  subtitle files beside the first output, via the optional `SubtitleMaker` port (render's
  `subtitlesFor`) and `WorkStore.writeReelText` (atomic, `PATH_OUTSIDE_HOME` outside the home).
  Quick call, no job; `takenReelNames` reserves a reel's name while its `.srt`/`.vtt` exists.
  `translation: true` also writes `take1.<lang>.srt` (per format) from `captions.translation`;
  `SubtitleMaker.make` returns `{ files (lang on a translation file), warnings }`.
- `export_project`: jobId of a finished render (+ `overlay`, `force`) → an `export` job (`ej-`)
  writing `take1.fcpxml`, `take1 premiere.xml`, `take1 overlay.mov` and `take1.srt` beside the first
  output, via the optional `ProjectExporter` port (encode's `projectFiles` + `openOverlayEncoder`,
  render's `graphicsOnly`, with the render job's look so the overlay carries its emoji pops and flashes). `JobQueue` workers: `export` is optional (`canRun('export')`; a missing
  worker fails with `WORKER_MISSING`); `takenReelNames` reserves a reel's name while its project
  files exist.
- `render` sound options (not plan fields; they join the job key, which stays the planId alone
  without them): `enhanceAudio` `off`/`light`/`standard`/`strong` and `censor { mode bleep|mute,
words (one word each, `act*` = prefix), defaultList }`. The list (English and Hinglish,
  romanised and Devanagari, `DEFAULT_CENSOR_WORDS`) is matched against what each kept word shows
  (override, else transcript), never by an LLM; hits go to encode as source ranges and are
  masked in the captions (`f***`, as overrides on an in-memory copy of the plan) and in
  `export_subtitles`. No hit is a `CENSOR_NO_MATCH` warning; the job result has `voice`.
- `brand_vocabulary`: `add [{ term, soundsLike? }]` / `remove` → the saved list
  (`<home>/.work/brand-vocabulary.json`, `WorkStore.loadBrandTerms/saveBrandTerms`). `plan_edit`
  adds a `captions.replace` rule per term heard in the kept words (case and spacing, listed
  sound-alikes, near misses of 8+ letter names only on words whisper was unsure of), after the
  analysis checks and never over the plan's own rules or overrides; the reply lists them as
  `brandRules`.
- `clone_style`: 1–10 local files (3–5 advised) + `name` (+ `profileId`) → a saved profile in
  `<home>/.work/styles/<profileId>.json`; long runs return a jobId.
- `revise`: planId + 1–30 commands `{ op, … }` → a new planId as one undo step. Ops: `add_cut`,
  `remove_cut`, `retime_cut`, `set_captions_enabled`, `set_caption_emphasis`,
  `set_caption_override`, `clear_caption_override`, `set_caption_replace`,
  `clear_caption_replace`, `set_caption_translations`, `set_caption_translation`,
  `clear_caption_translation`, `clear_caption_translations`, `set_caption_translation_show`,
  `swap_style`, `set_style_slot`,
  `clear_style_slot`, `add_visual`, `remove_visual`, `update_visual`, `add_camera_move`,
  `remove_camera_move`, `set_music`, `clear_music`, `add_sfx`, `remove_sfx`, `add_broll`,
  `remove_broll`, `update_broll` (cannot clear an optional field: remove and add again),
  `set_grade`, `clear_grade`, `set_canvases`, `auto_motion`. `undo` / `redo` take a planId; the history is kept on disk in
  `<home>/.work/<analysisId>/revisions.json`.
- B-roll (decision 0014): `plan_edit` expands `broll[].path` like `source.path`, inspects and
  probes each file once through the `BrollProbe` port (encode's `probeBroll`; HEIC → PNG on
  macOS), and runs render's `validateBroll` on the facts (`SlotValidator.validateBroll`). Missing
  file → `BROLL_FILE_NOT_FOUND`, folder or privacy block → `BROLL_NOT_READABLE`, unknown sound →
  `SFX_UNKNOWN` warning. `render` probes again (`ReelEngines.probeBroll`) and passes the facts as
  `broll`; a file deleted since `plan_edit` fails the job with its code. `list_assets` lists each
  style's `brollTransitions` (the built-in `fade` for a style without broll.json); `plan_edit`
  and `revise` give the look times of each B-roll.
- `auto_motion { intensity? }` (revise op, `subtle` | `normal` | `punchy`, default `normal`): a pure
  pass (`src/domain/auto-motion*.ts`) that fills the gaps between the plan's own camera moves with
  punch-ins and zooms in turn (one per 4–6 s beat), adds punch/hit accents on featured, emphasised
  and number words up to the plan's limit of three, and sound effects the Ghost Editor way: a
  whoosh on the hook card and featured cards, an impact on hit accents, a pop on punches, swooshes
  on punch-ins, B-roll and (from `normal`) zooms; cuts stay dry (nothing starts or peaks within
  150 ms of one), only emphasis hits may start on a word's onset (others move up to 250 ms earlier
  or are dropped), 6/9/12 hits a minute at most for subtle/normal/punchy, kit variants in turn with
  no file twice in a row, each starting its `peakAtMs` before its moment, `gainDb` −9/−6/−4 (encode
  sets the level under the voice). Whooshes leave 2 slots a minute of the budget to other sounds,
  and impacts leave 1 of those to a light pop or swoosh (punches, punch-ins, B-roll); slots
  nothing else fits are handed back. With catalogue music whose grid is
  clear (`hasClearBeat`) the camera starts, accents and these hits move onto the nearest beat
  within ±120 ms, or, with none in reach, onto the eighth note between two beats (not across a
  cut) within ±120 ms; with no music or
  an unclear grid (lofi-again, unsolved-investigation) nothing moves, and revise's description says
  which. Added items have `auto-` ids; a re-run replaces only those. Moves stay out of split and
  full-screen visuals, accents off a visual's entrance; a later revise that changes the visuals
  trims or drops the `auto-` moves that now sit under one.
- `render_draft` (decision 0017): planId + a window of at most 10 s (+ `canvas`, `scale`, `stride`,
  look and sound options) → `{ videoPath, audioPath?, audioError?, firstFrame, frameCount, fps,
startMs, endMs, mime, audioMime?, audioPrimingSec?, cached }`, through the `DraftRenderer` port
  (real: encode's window source, render's range, the draft encoder and the audio master) and
  `DraftService` (`src/application/draft-reel.ts`: one draft at a time, latest wins, same key
  joins, cache in `<home>/.work/drafts/` via `DraftStore`, keys from `DraftInputs`). Not a job.
  Errors: `DRAFT_OUT_OF_RANGE`, plan errors as `render`, `ABORTED` when superseded.
- Windows: drive, forward-slash and UNC paths are absolute; `REELSMITH_HOME` defaults to
  `~/Videos/Reelsmith` off macOS.

## Native helper `native/vision` → `reelsmith-vision`

```
reelsmith-vision segment --in-size WxH --out-size WxH --quality fast|balanced|accurate [--ema A]
  stdin: BGRA frames (W*H*4 bytes each)  stdout: gray8 frames (out W*H bytes each)
  stderr: JSON lines {"event":"start"|"progress"|"error", ...}
  exit: 0 ok, 1 IO error (e.g. EPIPE), 2 bad args, 3 unsupported OS, 4 truncated frame,
        5 Vision failure; 137 (SIGKILL, no stderr) at launch = quarantined → HELPER_BLOCKED
  stderr error events carry code: BAD_ARGS | UNSUPPORTED_OS | TRUNCATED_FRAME | VISION_FAILED | IO_ERROR
  --quality is required (no default); Phase 1 default from D1 (0005): balanced, masks 540×960
reelsmith-vision text --in-size WxH
  stdin: BGRA frames (W*H*4 bytes each)  stdout: one JSON line per frame,
  {"boxes":[{"x","y","w","h","text","confidence"}]} in 0–1 frame units, origin top left
  (VNRecognizeTextRequest, accurate, no language correction); same exits and stderr events
reelsmith-vision version   → {"name":"reelsmith-vision","version":"x.y.z","macos":"…"}
```

analyze's `createAppleVisionTextFinder({runner, ffmpeg, helper})` (port `TextFinder`) decodes
each moment at the clip's full size and pipes the frames through `text`; it resolves undefined
off macOS or when the helper fails (`createNoopTextFinder`).
