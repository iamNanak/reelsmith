import type { EngineError } from '@reelsmith/schema';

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
