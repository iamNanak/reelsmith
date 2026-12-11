import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { Size } from '../domain/geometry.js';
import type { FrameSink, FrameSource, RgbaFrame } from '../ports/frame.port.js';
import type { Surface } from '../ports/surface.port.js';
import type { FramePasses } from './frame-passes.js';

export type ProgressFn = (progress: { stage: string; percent: number; note?: string }) => void;

export interface TimelineRun {
  readonly source: FrameSource;
  readonly sink: FrameSink;
  readonly surface: Surface;
  readonly passes: FramePasses;
  /** Output frames to write; extra source frames are ignored. */
  readonly frameCount: number;
  readonly now: () => number;
  readonly signal?: AbortSignal;
  readonly onProgress?: ProgressFn;
}

const PROGRESS_EVERY_MS = 1000;

export const ABORTED: EngineError = engineError('ABORTED', 'The render was cancelled.');

/** encode rejects with an Error carrying an EngineError (EncodeFailure); keep its code. */
export function carriedError(cause: unknown): EngineError | undefined {
  if (typeof cause !== 'object' || cause === null || !('error' in cause)) return undefined;
  const { error } = cause;
  if (typeof error !== 'object' || error === null) return undefined;
  const { code, message, hint } = error as Partial<EngineError>;
  if (typeof code !== 'string' || typeof message !== 'string') return undefined;
  return engineError(code, message, typeof hint === 'string' ? hint : undefined);
}

export async function write(
  sink: FrameSink,
  frame: Uint8Array,
): Promise<Result<true, EngineError>> {
  try {
    await sink.write(frame);
    return ok(true);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return err(
      carriedError(cause) ?? engineError('ENCODE_FAILED', `The encoder stopped: ${detail}`),
    );
  }
}

/** napi frees pixel buffers only when the event loop turns (0006 point 4), so turn it. */
export function turn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export function progress(run: TimelineRun) {
  let lastAt = run.now();
  return (written: number) => {
    const at = run.now();
    if (at - lastAt < PROGRESS_EVERY_MS && written < run.frameCount) return;
    lastAt = at;
    const percent = run.frameCount === 0 ? 100 : (written / run.frameCount) * 100;
    run.onProgress?.({
      stage: 'render',
      percent,
      note: `${String(written)}/${String(run.frameCount)} frames`,
    });
  };
}

function sourceShort(written: number, expected: number): EngineError {
  return engineError(
    'SOURCE_SHORT',
    `The source ended after ${String(written)} of ${String(expected)} frames.`,
    'Analyze the clip again; the file may have changed or be damaged.',
  );
}

/** encode must deliver frames at the canvas being rendered; anything else is a wiring error. */
export function sizeMismatch(frame: Size, surface: Size): EngineError {
  const got = `${String(frame.width)}×${String(frame.height)}`;
  const want = `${String(surface.width)}×${String(surface.height)}`;
  return engineError(
    'SOURCE_SIZE_MISMATCH',
    `The source frames are ${got}, but the canvas being rendered is ${want}.`,
    'Open the source frames for the same canvas the render names.',
  );
}

/** Pads a source that ended exactly one frame early (rounding) by repeating the last frame. */
export async function finish(run: TimelineRun, written: number, last: Uint8Array | undefined) {
  const missing = run.frameCount - written;
  if (missing <= 0) return ok(written);
  if (missing > 1 || last === undefined) return err(sourceShort(written, run.frameCount));
  const repeated = await write(run.sink, last);
  return repeated.ok ? ok(written + 1) : repeated;
}

/** Checks the frame's size, gets its B-roll ready (if any), draws it and reads it back. */
export async function drawOne(
  run: TimelineRun,
  frame: RgbaFrame,
  index: number,
): Promise<Result<Uint8Array, EngineError>> {
  if (frame.width !== run.surface.width || frame.height !== run.surface.height) {
    return err(sizeMismatch(frame, run.surface));
  }
  const ready = await run.passes.beforeDraw?.(index);
  if (ready !== undefined && !ready.ok) return ready;
  run.passes.draw(frame, index);
  // A new buffer each frame (Surface.read): the sink may still hold the previous one.
  return ok(run.surface.read());
}

/**
 * Pulls each source frame, draws it and hands it to the sink, waiting for the sink every
 * frame. Returns how many frames were written. It never closes or aborts the sink.
 */
export async function renderTimeline(run: TimelineRun): Promise<Result<number, EngineError>> {
  const report = progress(run);
  let written = 0;
  let last: Uint8Array | undefined;
  for await (const frame of run.source.frames()) {
    if (written >= run.frameCount) break;
    if (run.signal?.aborted === true) return err(ABORTED);
    const drawn = await drawOne(run, frame, written);
    if (!drawn.ok) return drawn;
    last = drawn.value;
    const sent = await write(run.sink, last);
    if (!sent.ok) return sent;
    written += 1;
    report(written);
    await turn();
  }
  if (run.signal?.aborted === true) return err(ABORTED);
  return finish(run, written, last);
}
