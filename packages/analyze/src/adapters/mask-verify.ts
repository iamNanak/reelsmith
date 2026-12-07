// Steps shared by every Masker adapter: the disk check before, and the read-back after.
import type { ProcessError, ProcessRunner, WorkFs } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { checkMask, parseMaskFacts } from '../domain/mask-check.js';
import { countFramesArgs } from '../domain/mask-commands.js';
import { hasRoomForMask, type MaskSize } from '../domain/mask-geometry.js';
import type { PipelineOutcome } from './mask-pipeline.js';
import { FFMPEG_INSTALL, toolError } from './tool-error.js';

export interface RoomCheck {
  readonly fs: Pick<WorkFs, 'freeBytes'>;
  readonly outDir: string;
  readonly size: MaskSize;
  readonly durationMs: number;
}

/** DISK_FULL when the mask (with a safety margin) would not fit next to the analysis. */
export async function checkMaskRoom(check: RoomCheck): Promise<Result<void, EngineError>> {
  const freeBytes = await check.fs.freeBytes(check.outDir);
  const { size: geometry, durationMs } = check;
  if (hasRoomForMask({ geometry, durationMs, freeBytes })) return ok(undefined);
  return err(
    engineError(
      'DISK_FULL',
      'Not enough free disk space for the person mask.',
      'Free some disk space and analyse the clip again.',
    ),
  );
}

export interface MaskReadBack {
  readonly runner: ProcessRunner;
  readonly ffprobe: string;
  readonly output: string;
  readonly size: MaskSize;
  /** One per video frame on the grid; ±1 is accepted. */
  readonly expectedFrames: number;
  readonly signal?: AbortSignal;
}

/** Decodes the written mask and checks its size and frame count. */
export async function verifyMaskFile(job: MaskReadBack): Promise<Result<void, EngineError>> {
  const run = await job.runner.run(
    { file: job.ffprobe, args: countFramesArgs(job.output) },
    job.signal ? { signal: job.signal } : {},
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
  return checkMask({ facts, expectedFrames: job.expectedFrames, size: job.size });
}

type Exit = PipelineOutcome['decode'];

/** The pipeline's own failure, ignoring processes stopped because a sibling failed. */
export function ownFailure(exit: Exit): ProcessError | undefined {
  return exit.ok || exit.error.kind === 'aborted' ? undefined : exit.error;
}

/** An ffmpeg failure on either end of the pipeline, as MASK_FAILED or TOOL_MISSING. */
export function ffmpegFailure(outcome: PipelineOutcome): EngineError | undefined {
  const ffmpegError = ownFailure(outcome.decode) ?? ownFailure(outcome.encode);
  if (ffmpegError === undefined) return undefined;
  return toolError(ffmpegError, {
    tool: 'ffmpeg',
    install: FFMPEG_INSTALL,
    exitCode: 'MASK_FAILED',
    exitMessage: 'ffmpeg failed while making the person mask.',
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
