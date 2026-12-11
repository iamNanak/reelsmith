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
  keptEvenFrames,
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
 * at or just before the span when there is one within 3 s and the copy keeps an even frame grid,
 * else a frame-exact re-encode on a constant grid.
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
  return cutEvenly(deps, { req, choice, rate });
}

/** The chosen cut; an uneven copy is redone as a frame-exact re-encode. */
async function cutEvenly(
  deps: EncoderDeps,
  run: CutRun,
): Promise<Result<CutSpanResult, EngineError>> {
  const made = await writeCut(deps, run);
  if (!made.ok) return made;
  if (made.value.even) return ok(made.value.result);
  await deps.fs.remove(`${run.req.outPath}.part`);
  const encode = { mode: 'encode' as const, fromMs: run.req.startMs };
  const encoded = await writeCut(deps, { ...run, choice: encode });
  return encoded.ok ? ok(encoded.value.result) : encoded;
}

interface CutRun {
  readonly req: CutSpanRequest;
  readonly choice: ReturnType<typeof chooseCut>;
  readonly rate: FrameRate;
}

/**
 * ffmpeg into `.part`, probed, then renamed; the part is removed on any failure. An uneven
 * copy is left as `.part` (even: false) for the caller to redo as a re-encode.
 */
async function writeCut(
  deps: EncoderDeps,
  { req, choice, rate }: CutRun,
): Promise<Result<{ result: CutSpanResult; even: boolean }, EngineError>> {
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
  const { mode, fromMs } = choice;
  const result = { path: req.outPath, offsetMs: fromMs, mode, durationMs: made.value.durationMs };
  const video = made.value.video;
  if (mode === 'copy' && video !== undefined && !keptEvenFrames(video)) {
    return ok({ result, even: false });
  }
  await deps.fs.rename(partPath, req.outPath);
  return ok({ result, even: true });
}
