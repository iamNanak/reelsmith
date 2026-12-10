import { engineError, type EngineError } from '@reelsmith/schema';
import { classifyFfmpegFailure } from '../domain/classify-failure.js';
import type { FrameReading } from '../ports/process-runner.port.js';

/**
 * Thrown from frame iterators and sink writes, which have no Result channel (0003's
 * FrameSource/FrameSink shapes). Carries the classified EngineError for the caller.
 */
export class EncodeFailure extends Error {
  constructor(readonly error: EngineError) {
    super(`${error.code}: ${error.message}`);
    this.name = 'EncodeFailure';
  }
}

/** A controller that also aborts when `parent` does, so we can stop a child on our own. */
export function linkedAbort(parent: AbortSignal | undefined): AbortController {
  const controller = new AbortController();
  const follow = (): void => {
    controller.abort();
  };
  if (parent?.aborted === true) follow();
  else parent?.addEventListener('abort', follow, { once: true });
  return controller;
}

/**
 * After the last frame: how ffmpeg ended. A failed exit is classified even when it cut a frame
 * short (a crash mid-frame); a clean exit that left a partial frame means unreadable output.
 */
export async function checkExit(reading: FrameReading): Promise<void> {
  const exit = await reading.done();
  if (!exit.ok) throw new EncodeFailure(classifyFfmpegFailure(exit.error));
  if (exit.value.partialBytes !== 0) {
    throw new EncodeFailure(engineError('INPUT_CORRUPT', 'The clip ended mid-frame.'));
  }
}
