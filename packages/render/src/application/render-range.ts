import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { RgbaFrame } from '../ports/frame.port.js';
import {
  ABORTED,
  drawOne,
  finish,
  progress,
  renderTimeline,
  sizeMismatch,
  turn,
  write,
  type TimelineRun,
} from './render-timeline.js';

/** A draft range: only `indices` (ascending, unique output frames) are drawn and written. */
export interface RangeRun extends TimelineRun {
  readonly indices: readonly number[];
}

/** The frames to read: the drawn ones and those warmed first (FramePasses.warmIndices). */
function framesToRead(run: RangeRun): readonly number[] {
  const warm = run.passes.warmIndices?.(run.indices) ?? [];
  return [...new Set([...warm, ...run.indices])].sort((a, b) => a - b);
}

/** Warms a frame the range does not draw; a frame of the wrong size stops the range. */
async function warmOne(run: RangeRun, frame: RgbaFrame, index: number) {
  if (frame.width !== run.surface.width || frame.height !== run.surface.height) {
    return err(sizeMismatch(frame, run.surface));
  }
  await run.passes.warm?.(frame, index);
  return ok(true);
}

/** Warms a frame the range skips, or draws one it keeps and writes it (its pixels returned). */
async function step(
  run: RangeRun,
  frame: RgbaFrame,
  at: { readonly index: number; readonly draw: boolean },
): Promise<Result<Uint8Array | undefined, EngineError>> {
  if (!at.draw) {
    const warmed = await warmOne(run, frame, at.index);
    return warmed.ok ? ok(undefined) : warmed;
  }
  const made = await drawOne(run, frame, at.index);
  if (!made.ok) return made;
  const sent = await write(run.sink, made.value);
  return sent.ok ? made : sent;
}

/**
 * Reads the chosen source frames (the drawn ones and the frames to warm, in order), warms or
 * draws each exactly as the full render would, and writes only the drawn ones. Progress and the
 * one-frame-short rule count the drawn frames. It never closes or aborts the sink.
 */
export async function renderRange(run: RangeRun): Promise<Result<number, EngineError>> {
  if (run.indices.length === 0) return ok(0);
  const all = framesToRead(run);
  const drawn = new Set(run.indices);
  const counted = { ...run, frameCount: run.indices.length };
  const report = progress(counted);
  let written = 0;
  let last: Uint8Array | undefined;
  for await (const [k, frame] of numbered(run.source.frames(all))) {
    const index = all[k];
    if (index === undefined) break;
    if (run.signal?.aborted === true) return err(ABORTED);
    const done = await step(run, frame, { index, draw: drawn.has(index) });
    if (!done.ok) return done;
    if (done.value === undefined) continue;
    last = done.value;
    written += 1;
    report(written);
    await turn();
  }
  if (run.signal?.aborted === true) return err(ABORTED);
  return finish(counted, written, last);
}

/** Each item with its position. */
async function* numbered<T>(items: AsyncIterable<T>): AsyncGenerator<[number, T]> {
  let k = 0;
  for await (const item of items) yield [k++, item];
}

/** Every frame (renderTimeline), or only `frames.indices` (renderRange). */
export function drawFrames(
  run: TimelineRun,
  frames?: { readonly indices: readonly number[] },
): Promise<Result<number, EngineError>> {
  return frames === undefined
    ? renderTimeline(run)
    : renderRange({ ...run, indices: frames.indices });
}
