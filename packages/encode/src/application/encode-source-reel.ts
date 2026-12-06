import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import type { ColourWarning, HdrStrategy } from '../domain/colour-steps.js';
import { frameSpans, type FrameSpanPlan } from '../domain/frame-spans.js';
import type { LoudnormMeasurement } from '../domain/loudnorm.js';
import type { ProbeFacts } from '../domain/probe-facts.js';
import { frameToMs, SAMPLE_RATE } from '../domain/rational.js';
import type { ReelAudioSpec, ReelMusic } from '../domain/reel-audio.js';
import { buildSourceReelCommand, progressPercent } from '../domain/source-reel-command.js';
import { verifyOutput, type VerifiedOutput } from '../domain/verify-output.js';
import type { OutputFs } from '../ports/output-fs.port.js';
import type { SourceProbe } from '../ports/source-probe.port.js';
import { measureLoudness } from './measure-loudness.js';
import { runTool, type ToolDeps } from './run-tool.js';

export interface ProgressInfo {
  readonly stage: string;
  readonly percent: number;
  readonly note?: string;
}
export type ProgressFn = (p: ProgressInfo) => void;

export interface SourceReelDeps extends ToolDeps {
  readonly probe: SourceProbe;
  readonly fs: OutputFs;
}

export interface SourceReelRequest {
  readonly sourcePath: string;
  readonly frameRate: FrameRate;
  readonly timeline: Timeline;
  /** Final path. The caller picks a free name (never overwrite); `.part` is added here. */
  readonly outPath: string;
  readonly music?: ReelMusic;
  readonly hdr?: HdrStrategy;
  readonly signal?: AbortSignal;
  readonly onProgress?: ProgressFn;
}

export interface SourceReelResult extends VerifiedOutput {
  readonly outputPath: string;
  readonly loudness: LoudnormMeasurement;
  readonly warnings: readonly ColourWarning[];
}

/** Peak video + audio bitrate in bytes per second, and the free-space safety factor. */
const PEAK_BYTES_PER_SECOND = (14_000_000 + 192_000) / 8;
const SPACE_FACTOR = 2;

function parentDir(path: string): string {
  const at = path.lastIndexOf('/');
  return at <= 0 ? '/' : path.slice(0, at);
}

async function checkSpace(
  fs: OutputFs,
  req: SourceReelRequest,
  plan: FrameSpanPlan,
): Promise<EngineError | undefined> {
  const seconds = frameToMs(plan.frameCount, req.frameRate) / 1000;
  const needed = Math.ceil(seconds * PEAK_BYTES_PER_SECOND * SPACE_FACTOR);
  const free = await fs.freeBytes(parentDir(req.outPath));
  if (free >= needed) return undefined;
  const mb = (bytes: number): string => `${String(Math.ceil(bytes / 1e6))} MB`;
  return engineError(
    'DISK_FULL',
    `Not enough free disk space: need about ${mb(needed)}, have ${mb(free)}.`,
    'Free some disk space and render again.',
  );
}

interface Prepared {
  readonly source: ProbeFacts;
  readonly audio: ReelAudioSpec;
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
  if (plan.frameCount === 0) {
    return err(engineError('NOTHING_KEPT', 'The cuts remove the whole clip.', 'Keep some of it.'));
  }
  const space = await checkSpace(deps.fs, req, plan);
  if (space !== undefined) return err(space);
  const audio: ReelAudioSpec = {
    sourcePath: req.sourcePath,
    sourceHasAudio: probed.value.audio !== undefined,
    plan,
    ...(req.music === undefined ? {} : { music: req.music }),
  };
  return ok({ source: probed.value, audio });
}

async function encodeToPart(
  deps: SourceReelDeps,
  req: SourceReelRequest,
  prepared: Prepared & { loudness: LoudnormMeasurement; partPath: string },
): Promise<Result<readonly ColourWarning[], EngineError>> {
  const command = buildSourceReelCommand({
    audio: prepared.audio,
    source: prepared.source,
    rate: req.frameRate,
    loudness: prepared.loudness,
    partPath: prepared.partPath,
    ...(req.hdr === undefined ? {} : { hdr: req.hdr }),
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

async function verifyPart(
  deps: SourceReelDeps,
  req: SourceReelRequest,
  part: { path: string; frameCount: number },
): Promise<Result<VerifiedOutput, EngineError>> {
  const facts = await deps.probe.probe(part.path, req.signal);
  if (!facts.ok) return facts;
  return verifyOutput(facts.value, { frameRate: req.frameRate, frameCount: part.frameCount });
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
  const loudness = await measureLoudness(deps, prepared.value.audio, req.signal);
  if (!loudness.ok) return loudness;
  const partPath = `${req.outPath}.part`;
  const frameCount = prepared.value.audio.plan.frameCount;
  const encoded = await encodeToPart(deps, req, {
    ...prepared.value,
    loudness: loudness.value,
    partPath,
  });
  const verified = encoded.ok
    ? await verifyPart(deps, req, { path: partPath, frameCount })
    : encoded;
  if (!encoded.ok || !verified.ok) {
    await deps.fs.remove(partPath);
    return encoded.ok ? (verified as Result<never, EngineError>) : encoded;
  }
  await deps.fs.rename(partPath, req.outPath);
  req.onProgress?.({ stage: 'done', percent: 100 });
  return ok({
    ...verified.value,
    outputPath: req.outPath,
    loudness: loudness.value,
    warnings: encoded.value,
  });
}
