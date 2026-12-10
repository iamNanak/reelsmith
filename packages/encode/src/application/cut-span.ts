import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import {
  chooseCut,
  cutSpanArgs,
  keyframeProbeArgs,
  parseKeyframes,
  type CutMode,
} from '../domain/cut-span.js';
import type { EncoderDeps } from './output-checks.js';
import { runTool, stdoutText } from './run-tool.js';

export interface CutSpanRequest {
  /** The long source. */
  readonly input: string;
  /** Where the span goes; `.part` is written first and renamed once it probes as a video. */
  readonly outPath: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly signal?: AbortSignal;
}

export interface CutSpanResult {
  readonly path: string;
  /** Source time of the cut file's 0: the span starts `startMs - offsetMs` into the file. */
  readonly offsetMs: number;
  readonly mode: CutMode;
  readonly durationMs: number;
}

const withSignal = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });

/**
 * One span of a long source as its own MP4 (LGPL FFmpeg only): a stream copy from the keyframe
 * at or just before the span when there is one within 3 s, else a frame-exact re-encode.
 */
export async function cutSpan(
  deps: EncoderDeps,
  req: CutSpanRequest,
): Promise<Result<CutSpanResult, EngineError>> {
  const facts = await deps.probe.probe(req.input, req.signal);
  if (!facts.ok) return facts;
  const rate = facts.value.video?.avgFrameRate ?? facts.value.video?.rFrameRate;
  if (rate === undefined || rate.num <= 0) {
    return err(engineError('CLIP_NO_VIDEO', `${req.input} has no readable video stream.`));
  }
  const listed = await runTool(deps, {
    tool: 'ffprobe',
    args: keyframeProbeArgs(req.input, req.startMs),
    options: withSignal(req.signal),
  });
  if (!listed.ok) return listed;
  const choice = chooseCut(parseKeyframes(stdoutText(listed.value)), req.startMs);
  return writeCut(deps, { req, choice, rate });
}

interface CutRun {
  readonly req: CutSpanRequest;
  readonly choice: ReturnType<typeof chooseCut>;
  readonly rate: FrameRate;
}

/** ffmpeg into `.part`, probed, then renamed; the part is removed on any failure. */
async function writeCut(
  deps: EncoderDeps,
  { req, choice, rate }: CutRun,
): Promise<Result<CutSpanResult, EngineError>> {
  const partPath = `${req.outPath}.part`;
  const args = cutSpanArgs({
    inPath: req.input,
    partPath,
    choice,
    endMs: req.endMs,
    rate,
    encoders: deps.encoders,
  });
  const cut = await runTool(deps, { tool: 'ffmpeg', args, options: withSignal(req.signal) });
  const made = cut.ok ? await deps.probe.probe(partPath, req.signal) : cut;
  if (!made.ok) {
    await deps.fs.remove(partPath);
    return made;
  }
  await deps.fs.rename(partPath, req.outPath);
  const { mode, fromMs } = choice;
  return ok({ path: req.outPath, offsetMs: fromMs, mode, durationMs: made.value.durationMs });
}
