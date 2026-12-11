import {
  engineError,
  err,
  ok,
  type Canvas,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Grade,
  type Result,
  type Sfx,
  type Timeline,
} from '@reelsmith/schema';
import { reelSize } from '../domain/canvas.js';
import type { ColourWarning, HdrStrategy } from '../domain/colour-steps.js';
import { frameSpans, type FrameSpanPlan } from '../domain/frame-spans.js';
import type { LutGrade } from '../domain/grade-chain.js';
import type { LoudnormMeasurement } from '../domain/loudnorm.js';
import type { ProbeFacts } from '../domain/probe-facts.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import { holdFrames, videoFramesOnGrid } from '../domain/source-length.js';
import type { ReelAudioSpec, ReelMusic } from '../domain/reel-audio.js';
import { buildSourceReelCommand, progressPercent } from '../domain/source-reel-command.js';
import type { OutputWarning } from '../domain/output-qa.js';
import type { SourceWarning } from '../domain/source-warnings.js';
import type { VerifiedOutput } from '../domain/verify-output.js';
import { checkOutput } from './check-output.js';
import type { SfxLevels } from '../domain/sfx-levels.js';
import { levelSounds } from './level-sounds.js';
import { measureLoudness } from './measure-loudness.js';
import {
  checkSpace,
  nothingKept,
  verifyPart,
  type EncoderDeps,
  type ProgressFn,
} from './output-checks.js';
import { prepareSounds, resolveGrade, type AudioWarning } from './reel-assets.js';
import type { Framing, ReframeMode } from './reframe-source.js';
import { resolveFraming } from './source-framing.js';
import { runTool } from './run-tool.js';

export type SourceReelDeps = EncoderDeps;

export interface SourceReelRequest {
  readonly sourcePath: string;
  readonly frameRate: FrameRate;
  readonly timeline: Timeline;
  /** Final path. The caller picks a free name (never overwrite); `.part` is added here. */
  readonly outPath: string;
  readonly music?: ReelMusic;
  readonly hdr?: HdrStrategy;
  /** Output aspect (default 9:16); the size comes from schema's `canvasSize`. */
  readonly canvas?: Canvas;
  /** The plan's `grade`: an owned LUT by id. Unknown id → LUT_UNKNOWN. */
  readonly grade?: Grade;
  /** The plan's `audio.sfx` (source times). Unknown, missing or cut sounds are warnings. */
  readonly sfx?: readonly Sfx[];
  /** Sound effects' steps under the voice by role (default ui −14, whoosh −12, impact −8 dB). */
  readonly sfxLevels?: Partial<SfxLevels>;
  /**
   * analyze's face-track.json: with `reframe` absent or `face`, the crop follows the main face
   * exactly as in frame mode (same path, same FFmpeg expression). Without a usable track the
   * centre crop is kept and REFRAME_NO_FACE_TRACK is reported.
   */
  readonly faceTrackPath?: string;
  /** The plan's `reframe`; `center` always takes the centre crop. Absent → `face`. */
  readonly reframe?: ReframeMode;
  readonly signal?: AbortSignal;
  readonly onProgress?: ProgressFn;
  /**
   * Called before encoding for each sound effect left out (SFX_UNKNOWN, SFX_MISSING, SFX_CUT)
   * and for a face reframe that fell back to the centre crop (REFRAME_NO_FACE_TRACK); after the
   * rename, for each output QA finding (OUTPUT_*, CUT_IN_SOUND).
   */
  readonly onWarning?: (warning: SourceReelWarning) => void;
}

export type SourceReelWarning = AudioWarning | SourceWarning | OutputWarning;

export interface SourceReelResult extends VerifiedOutput {
  readonly outputPath: string;
  readonly loudness: LoudnormMeasurement;
  readonly warnings: readonly ColourWarning[];
}

interface Prepared {
  readonly source: ProbeFacts;
  readonly audio: ReelAudioSpec;
  readonly size: CanvasSize;
  readonly grade: LutGrade | undefined;
  readonly framing: Framing;
}

/** The face-following crop path (or blur-fill) for source mode, as openSourceFrames makes it. */
async function sourceFraming(
  deps: SourceReelDeps,
  req: SourceReelRequest,
  at: { readonly source: ProbeFacts; readonly plan: FrameSpanPlan; readonly size: CanvasSize },
): Promise<Framing> {
  const { video } = at.source;
  if (video === undefined) return {};
  const framing = await resolveFraming(deps, {
    ...req,
    reader: deps.faceTracks,
    plan: at.plan,
    rate: req.frameRate,
    display: { width: video.displayWidth, height: video.displayHeight },
    size: at.size,
    durationMs: at.source.durationMs,
  });
  if (framing.warning !== undefined) req.onWarning?.(framing.warning);
  return framing;
}

async function prepare(
  deps: SourceReelDeps,
  req: SourceReelRequest,
): Promise<Result<Prepared, EngineError>> {
  const probed = await deps.probe.probe(req.sourcePath, req.signal);
  if (!probed.ok) return probed;
  if (probed.value.video === undefined) {
    return err(engineError('INPUT_CORRUPT', 'The clip has no video stream.'));
  }
  const plan = frameSpans(req.timeline.segments, { rate: req.frameRate, sampleRate: SAMPLE_RATE });
  if (plan.frameCount === 0) return err(nothingKept());
  const grade = resolveGrade(deps.assets, req.grade, {
    timeline: req.timeline,
    rate: req.frameRate,
    frameCount: plan.frameCount,
  });
  if (!grade.ok) return grade;
  const space = await checkSpace(deps.fs, req, plan);
  if (space !== undefined) return err(space);
  const { sounds, warnings } = prepareSounds(deps.assets, { ...req, plan, rate: req.frameRate });
  for (const warning of warnings) req.onWarning?.(warning);
  const size = reelSize(req.canvas);
  const framing = await sourceFraming(deps, req, { source: probed.value, plan, size });
  const audio: ReelAudioSpec = {
    sourcePath: req.sourcePath,
    sourceHasAudio: probed.value.audio !== undefined,
    plan,
    ...(req.music === undefined ? {} : { music: req.music }),
    ...(sounds.length === 0 ? {} : { sounds }),
  };
  return ok({ source: probed.value, audio, size, grade: grade.value, framing });
}

async function encodeToPart(
  deps: SourceReelDeps,
  req: SourceReelRequest,
  prepared: Prepared & { loudness: LoudnormMeasurement; partPath: string },
): Promise<Result<readonly ColourWarning[], EngineError>> {
  const { video } = prepared.source;
  const videoFrames = video === undefined ? undefined : videoFramesOnGrid(video, req.frameRate);
  const command = buildSourceReelCommand({
    audio: prepared.audio,
    source: prepared.source,
    holdFrames: holdFrames(prepared.audio.plan, videoFrames),
    rate: req.frameRate,
    size: prepared.size,
    loudness: prepared.loudness,
    partPath: prepared.partPath,
    encoders: deps.encoders,
    ...(req.hdr === undefined ? {} : { hdr: req.hdr }),
    ...(prepared.grade === undefined ? {} : { grade: prepared.grade }),
    ...(prepared.framing.path === undefined ? {} : { reframe: prepared.framing.path }),
    ...(prepared.framing.fill === undefined ? {} : { fill: prepared.framing.fill }),
  });
  const frames = prepared.audio.plan.frameCount;
  const onStderrLine = (line: string): void => {
    const percent = progressPercent(line, frames);
    if (percent !== undefined) req.onProgress?.({ stage: 'encode', percent });
  };
  const options = { onStderrLine, ...(req.signal === undefined ? {} : { signal: req.signal }) };
  const run = await runTool(deps, { tool: 'ffmpeg', args: command.args, options });
  return run.ok ? ok(command.warnings) : run;
}

async function reportQa(deps: SourceReelDeps, req: SourceReelRequest, prepared: Prepared) {
  const { onWarning } = req;
  if (onWarning === undefined) return;
  const { audio, size } = prepared;
  const warnings = await checkOutput(deps, {
    reelPath: req.outPath,
    size,
    rate: req.frameRate,
    plan: audio.plan,
    sourcePath: audio.sourcePath,
    sourceHasAudio: audio.sourceHasAudio,
    hasMusic: audio.music !== undefined,
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  });
  for (const warning of warnings) onWarning(warning);
}

/**
 * Source mode: turns a clip plus the plan's cuts straight into a finished reel (no render
 * pass): two-pass loudness, VideoToolbox encode to `<outPath>.part`, ffprobe verification,
 * then an atomic rename. On any failure the `.part` file is removed.
 */
export async function encodeSourceReel(
  deps: SourceReelDeps,
  req: SourceReelRequest,
): Promise<Result<SourceReelResult, EngineError>> {
  const prepared = await prepare(deps, req);
  if (!prepared.ok) return prepared;
  req.onProgress?.({ stage: 'loudness', percent: 0 });
  const audio = await levelSounds(deps, { ...req, audio: prepared.value.audio });
  const loudness = await measureLoudness(deps, audio, req.signal);
  if (!loudness.ok) return loudness;
  const partPath = `${req.outPath}.part`;
  const frameCount = prepared.value.audio.plan.frameCount;
  const encoded = await encodeToPart(deps, req, {
    ...prepared.value,
    audio,
    loudness: loudness.value,
    partPath,
  });
  const { size } = prepared.value;
  const part = { path: partPath, frameCount, frameRate: req.frameRate, size };
  const verified = encoded.ok ? await verifyPart(deps, part, req.signal) : encoded;
  if (!encoded.ok || !verified.ok) {
    await deps.fs.remove(partPath);
    return encoded.ok ? (verified as Result<never, EngineError>) : encoded;
  }
  await deps.fs.rename(partPath, req.outPath);
  await reportQa(deps, req, prepared.value);
  req.onProgress?.({ stage: 'done', percent: 100 });
  return ok({
    ...verified.value,
    outputPath: req.outPath,
    loudness: loudness.value,
    warnings: encoded.value,
  });
}
