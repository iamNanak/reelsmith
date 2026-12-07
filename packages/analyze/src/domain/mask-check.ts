import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { MaskSize } from './mask-geometry.js';

/** What ffprobe -count_frames read back from the written mask. */
export interface MaskFacts extends MaskSize {
  readonly frames: number;
}

/** Reads `{"streams":[{"width","height","nb_read_frames"}]}` from ffprobe JSON. */
export function parseMaskFacts(json: unknown): MaskFacts | undefined {
  if (typeof json !== 'object' || json === null) return undefined;
  const streams = (json as { streams?: unknown }).streams;
  const first: unknown = Array.isArray(streams) ? streams[0] : undefined;
  if (typeof first !== 'object' || first === null) return undefined;
  const { width, height, nb_read_frames: count } = first as Record<string, unknown>;
  const frames = Number(count);
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(frames)) {
    return undefined;
  }
  return { width, height, frames };
}

export interface MaskCheckInput {
  readonly facts: MaskFacts | undefined;
  readonly expectedFrames: number;
  readonly size: MaskSize;
}

/** Frames short or extra beyond this make the mask unusable (encode repeats at most one). */
const FRAME_TOLERANCE = 1;

/** The mask is usable when it has the planned size and one frame per grid frame (±1). */
export function checkMask({
  facts,
  expectedFrames,
  size,
}: MaskCheckInput): Result<void, EngineError> {
  if (facts === undefined) {
    return err(engineError('MASK_FAILED', 'The written person mask could not be read back.'));
  }
  if (facts.width !== size.width || facts.height !== size.height) {
    const got = `${String(facts.width)}x${String(facts.height)}`;
    return err(engineError('MASK_FAILED', `The person mask is ${got}, not the planned size.`));
  }
  if (Math.abs(facts.frames - expectedFrames) > FRAME_TOLERANCE) {
    const counts = `${String(facts.frames)} frames; the clip has ${String(expectedFrames)}`;
    return err(engineError('MASK_FAILED', `The person mask has ${counts}.`));
  }
  return ok(undefined);
}
