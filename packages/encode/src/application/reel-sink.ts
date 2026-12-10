import {
  engineError,
  err,
  ok,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import { classifyFfmpegFailure } from '../domain/classify-failure.js';
import { rgbaFrameBytes } from '../domain/canvas.js';
import type { RunningProcess } from '../ports/process-runner.port.js';
import { EncodeFailure } from './frame-stream.js';
import type { OutputWarning } from '../domain/output-qa.js';
import { checkOutput, type OutputCheckRequest } from './check-output.js';

import { verifyPart, type PartFile, type ProgressFn, type ReelDeps } from './output-checks.js';

/* Structurally identical to render's FrameSink port (0003). */
export interface FrameSink {
  /** Resolves when ffmpeg has accepted the frame (backpressure). */
  write(frame: Uint8Array): Promise<void>;
  close(): Promise<Result<{ outputPath: string }, EngineError>>;
  abort(): Promise<void>;
}

export interface SinkSetup {
  readonly running: RunningProcess;
  readonly stop: AbortController;
  readonly frameCount: number;
  readonly frameRate: FrameRate;
  /** Canvas size: every frame must be exactly width × height × 4 bytes. */
  readonly size: CanvasSize;
  readonly partPath: string;
  readonly outPath: string;
  readonly onProgress?: ProgressFn;
  /** Output QA after the rename; its warnings go here. Absent → no QA pass. */
  readonly qa?: {
    readonly check: Omit<OutputCheckRequest, 'reelPath' | 'signal'>;
    readonly onWarning: (warning: OutputWarning) => void;
    readonly signal?: AbortSignal;
  };
  /** Checks the written `.part` before the rename; default: the reel's MP4 checks. */
  readonly verify?: (part: PartFile) => Promise<Result<unknown, EngineError>>;
}

type Exit = Awaited<ReturnType<RunningProcess['done']>>;

function exitError(exit: Exit): EngineError {
  return exit.ok
    ? engineError('ENCODE_FAILED', 'The encoder stopped before all frames were written.')
    : classifyFfmpegFailure(exit.error);
}

async function finish(deps: ReelDeps, setup: SinkSetup, exit: Exit) {
  if (!exit.ok) {
    await deps.fs.remove(setup.partPath);
    return err(exitError(exit));
  }
  const { partPath: path, frameCount, frameRate, size } = setup;
  const part = { path, frameCount, frameRate, size };
  const verified = await (setup.verify ?? ((p: PartFile) => verifyPart(deps, p)))(part);
  if (!verified.ok) {
    await deps.fs.remove(setup.partPath);
    return verified;
  }
  await deps.fs.rename(setup.partPath, setup.outPath);
  await reportQa(deps, setup);
  setup.onProgress?.({ stage: 'done', percent: 100 });
  return ok({ outputPath: setup.outPath });
}

async function reportQa(deps: ReelDeps, setup: SinkSetup): Promise<void> {
  const { qa } = setup;
  if (qa === undefined) return;
  const signal = qa.signal === undefined ? {} : { signal: qa.signal };
  const warnings = await checkOutput(deps, { ...qa.check, reelPath: setup.outPath, ...signal });
  for (const warning of warnings) qa.onWarning(warning);
}

/** Wraps a running encoder: RGBA frames in, a verified MP4 out on close. */
export function createReelSink(deps: ReelDeps, setup: SinkSetup): FrameSink {
  const { stdin } = setup.running;
  if (stdin === null) throw new Error('encoder stdin must be piped');
  // EPIPE when ffmpeg dies mid-write; close() reports the real reason from stderr.
  stdin.on('error', () => undefined);
  const exit = setup.running.done();
  let exited: Exit | undefined;
  void exit.then((result) => {
    exited = result;
  });
  let written = 0;
  const frameBytes = rgbaFrameBytes(setup.size);
  return {
    async write(frame) {
      if (frame.length !== frameBytes) {
        throw new Error(`frame is ${String(frame.length)} bytes, expected ${String(frameBytes)}`);
      }
      if (exited !== undefined) throw new EncodeFailure(exitError(exited));
      if (!stdin.write(frame)) {
        await Promise.race([new Promise((resolve) => stdin.once('drain', resolve)), exit]);
      }
      written += 1;
      setup.onProgress?.({ stage: 'encode', percent: (written / setup.frameCount) * 100 });
    },
    async close() {
      stdin.end();
      return finish(deps, setup, await exit);
    },
    async abort() {
      setup.stop.abort();
      await exit;
      await deps.fs.remove(setup.partPath);
    },
  };
}
