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

/**
 * Splits a byte stream into fixed-size frames (e.g. 8,294,400-byte RGBA frames from
 * ffmpeg's stdout). Each yielded frame is a fresh buffer the consumer may keep.
 * Throws if the stream ends in the middle of a frame.
 */
export async function* fixedSizeFrames(
  stream: AsyncIterable<Uint8Array>,
  frameBytes: number,
): AsyncGenerator<Uint8Array> {
  let frame = new Uint8Array(frameBytes);
  let filled = 0;
  for await (const chunk of stream) {
    let offset = 0;
    while (offset < chunk.length) {
      const take = Math.min(frameBytes - filled, chunk.length - offset);
      frame.set(chunk.subarray(offset, offset + take), filled);
      filled += take;
      offset += take;
      if (filled === frameBytes) {
        yield frame;
        frame = new Uint8Array(frameBytes);
        filled = 0;
      }
    }
  }
  if (filled !== 0) {
    throw new Error(`stream ended mid-frame (${String(filled)} of ${String(frameBytes)} bytes)`);
  }
}
