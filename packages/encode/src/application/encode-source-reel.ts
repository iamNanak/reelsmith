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
import { frameSpans } from '../domain/frame-spans.js';
import type { LoudnormMeasurement } from '../domain/loudnorm.js';
import type { ProbeFacts } from '../domain/probe-facts.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import type { ReelAudioSpec, ReelMusic } from '../domain/reel-audio.js';
import { buildSourceReelCommand, progressPercent } from '../domain/source-reel-command.js';
import type { VerifiedOutput } from '../domain/verify-output.js';
import { measureLoudness } from './measure-loudness.js';
import {
  checkSpace,
  nothingKept,
  verifyPart,
  type ProgressFn,
  type ReelDeps,
} from './output-checks.js';
import { runTool } from './run-tool.js';

export type SourceReelDeps = ReelDeps;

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
  if (plan.frameCount === 0) return err(nothingKept());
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
  const part = { path: partPath, frameCount, frameRate: req.frameRate };
  const verified = encoded.ok ? await verifyPart(deps, part, req.signal) : encoded;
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
