import { join } from 'node:path';
import type { ProcessError, ProcessRunner, WorkFs } from '@reelsmith/platform';
import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import { classifyHelperFailure } from '../domain/helper-failure.js';
import { checkMask, helperFramesDone, parseMaskFacts } from '../domain/mask-check.js';
import { countFramesArgs, MASK_FILE, maskArgs } from '../domain/mask-commands.js';
import {
  expectedMaskFrames,
  hasRoomForMask,
  maskGeometry,
  type MaskSize,
} from '../domain/mask-geometry.js';
import type { Masker, MaskRequest } from '../ports/support.port.js';
import { runMaskPipeline, type PipelineOutcome } from './mask-pipeline.js';
import { FFMPEG_INSTALL, toolError } from './tool-error.js';

export interface AppleVisionMaskerDeps {
  readonly runner: ProcessRunner;
  readonly ffmpeg: string;
  readonly ffprobe: string;
  /** Path of `reelsmith-vision` (see findVisionHelper), or its bare name to try PATH. */
  readonly helper: string;
  readonly fs: Pick<WorkFs, 'ensureDir' | 'freeBytes' | 'remove'>;
  /** Defaults to process.platform; anything but 'darwin' gives 'unavailable'. */
  readonly platform?: string;
}

type MaskStatus = 'none' | 'ready' | 'unavailable';

/**
 * Person masks with Apple Vision: ffmpeg → reelsmith-vision → ffmpeg into
 * `<outDir>/person-mask.mkv`, then the frame count is checked. Any failure removes the file.
 */
export function createAppleVisionMasker(deps: AppleVisionMaskerDeps): Masker {
  return { mask: (req) => maskClip(deps, req) };
}

async function maskClip(
  deps: AppleVisionMaskerDeps,
  req: MaskRequest,
): Promise<Result<MaskStatus, EngineError>> {
  if ((deps.platform ?? process.platform) !== 'darwin') {
    return ok('unavailable');
  }
  const { frameRate } = req.media;
  if (frameRate === undefined) {
    return err(engineError('FRAME_RATE_UNKNOWN', 'The clip has no frame grid to mask on.'));
  }
  const job: MaskJob = { deps, req, size: maskGeometry(req.media), frameRate };
  const output = join(req.outDir, MASK_FILE);
  await deps.fs.ensureDir(req.outDir);
  const room = await checkRoom(job);
  if (!room.ok) return room;
  const made = await writeMask({ ...job, output });
  if (!made.ok) {
    await deps.fs.remove(output);
    return made;
  }
  return ok('ready');
}

interface MaskJob {
  readonly deps: AppleVisionMaskerDeps;
  readonly req: MaskRequest;
  readonly size: MaskSize;
  readonly frameRate: FrameRate;
}

async function checkRoom({ deps, req, size }: MaskJob): Promise<Result<void, EngineError>> {
  const freeBytes = await deps.fs.freeBytes(req.outDir);
  if (hasRoomForMask({ geometry: size, durationMs: req.media.durationMs, freeBytes })) {
    return ok(undefined);
  }
  return err(
    engineError(
      'DISK_FULL',
      'Not enough free disk space for the person mask.',
      'Free some disk space and analyse the clip again.',
    ),
  );
}

async function writeMask(job: MaskJob & { output: string }): Promise<Result<void, EngineError>> {
  const { deps, req, size, output, frameRate } = job;
  const frames = expectedMaskFrames({ durationMs: req.media.durationMs, frameRate });
  const args = maskArgs({ input: req.input, output, frameRate, size, frames });
  let masked: number | undefined;
  const outcome = await runMaskPipeline({
    onHelperLine: (line) => {
      masked = helperFramesDone(line) ?? masked;
    },
    runner: deps.runner,
    decode: { file: deps.ffmpeg, args: args.decode },
    segment: { file: deps.helper, args: args.segment },
    encode: { file: deps.ffmpeg, args: args.encode },
    ...(req.signal ? { signal: req.signal } : {}),
  });
  const failure = pipelineFailure(outcome, deps.helper);
  if (failure !== undefined) return err(failure);
  return verifyMask({ ...job, expectedFrames: Math.min(masked ?? frames, frames) });
}

/** The most telling failure: cancel, then the helper, then decode, then encode. */
function pipelineFailure(outcome: PipelineOutcome, helper: string): EngineError | undefined {
  if (outcome.cancelled) return engineError('ABORTED', 'Analysis was cancelled.');
  const own = (exit: PipelineOutcome['decode']): ProcessError | undefined =>
    exit.ok || exit.error.kind === 'aborted' ? undefined : exit.error;
  const helperError = own(outcome.segment);
  if (helperError !== undefined) return classifyHelperFailure(helperError, helper);
  const ffmpegError = own(outcome.decode) ?? own(outcome.encode);
  if (ffmpegError !== undefined) {
    return toolError(ffmpegError, {
      tool: 'ffmpeg',
      install: FFMPEG_INSTALL,
      exitCode: 'MASK_FAILED',
      exitMessage: 'ffmpeg failed while making the person mask.',
    });
  }
  const anyFailed = !outcome.decode.ok || !outcome.segment.ok || !outcome.encode.ok;
  return anyFailed ? engineError('MASK_FAILED', 'The person-mask pipeline stopped.') : undefined;
}

/**
 * Decodes the written mask and checks its size and frame count: one mask per video frame on the
 * grid (what the helper reports it masked, capped at the durationMs grid count), ±1.
 */
async function verifyMask(
  job: MaskJob & { output: string; expectedFrames: number },
): Promise<Result<void, EngineError>> {
  const { deps, req, size, output, expectedFrames } = job;
  const run = await deps.runner.run(
    { file: deps.ffprobe, args: countFramesArgs(output) },
    req.signal ? { signal: req.signal } : {},
  );
  if (!run.ok) {
    return err(
      toolError(run.error, {
        tool: 'ffprobe',
        install: FFMPEG_INSTALL,
        exitCode: 'MASK_FAILED',
        exitMessage: 'ffprobe could not read the person mask.',
      }),
    );
  }
  const facts = parseMaskFacts(parseJson(new TextDecoder().decode(run.value.stdout)));
  return checkMask({
    facts,
    expectedFrames,
    size,
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
