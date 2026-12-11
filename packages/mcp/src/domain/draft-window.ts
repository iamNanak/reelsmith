import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';

/** The longest draft window the Studio may ask for. */
export const MAX_DRAFT_MS = 10_000;

/** Draw every frame (1), every second frame (2), or 2 from 25 fps up ('auto'). */
export type DraftStride = 1 | 2 | 'auto';

/** How far a draft window is downscaled from the canvas. */
export type DraftScale = 0.25 | 0.5 | 1;

/** One draft window on the reel's frame grid. */
export interface DraftFrames {
  /** Output frame numbers to draw, ascending, `stride` apart. */
  readonly indices: readonly number[];
  /** The window file's frame rate: the reel's rate divided by the stride. */
  readonly fps: FrameRate;
  /** Time of the first frame (the window file's timestamp 0). */
  readonly startMs: number;
  /** Where the window ends: the asked end, or the reel's end in whole ms. */
  readonly endMs: number;
}

/** Frame positions this close to a whole number are treated as exact (float noise). */
const SNAP = 1e-6;

/** The first frame that starts at or after `ms` (the rule encode's grade ranges use). */
function frameAtOrAfter(ms: number, rate: FrameRate): number {
  const position = (ms * rate.num) / (1000 * rate.den);
  const nearest = Math.round(position);
  return Math.abs(position - nearest) < SNAP ? nearest : Math.ceil(position);
}

function frameStartMs(rate: FrameRate, index: number): number {
  return (index * 1000 * rate.den) / rate.num;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export function strideFor(stride: DraftStride, rate: FrameRate): 1 | 2 {
  if (stride !== 'auto') return stride;
  return rate.num / rate.den >= 25 ? 2 : 1;
}

function rateOver(rate: FrameRate, stride: 1 | 2): FrameRate {
  const den = rate.den * stride;
  const divisor = gcd(rate.num, den);
  return { num: rate.num / divisor, den: den / divisor };
}

function outOfRange(durationMs: number): EngineError {
  return engineError(
    'DRAFT_OUT_OF_RANGE',
    'The draft window is not inside the reel.',
    `Ask for at most 10 s inside the reel (0 … ${String(durationMs)} ms).`,
  );
}

/** The frames a draft window draws; DRAFT_OUT_OF_RANGE when it is empty, backwards or too long. */
export function draftFrames(req: {
  readonly frameCount: number;
  readonly rate: FrameRate;
  readonly startMs: number;
  readonly endMs: number;
  readonly stride: DraftStride;
}): Result<DraftFrames, EngineError> {
  const { frameCount, rate } = req;
  const reelEndMs = Math.round(frameStartMs(rate, frameCount));
  const { startMs, endMs } = req;
  const finite = Number.isFinite(startMs) && Number.isFinite(endMs);
  if (!finite || startMs < 0 || endMs <= startMs || endMs - startMs > MAX_DRAFT_MS) {
    return err(outOfRange(reelEndMs));
  }
  const stride = strideFor(req.stride, rate);
  const first = Math.ceil(frameAtOrAfter(req.startMs, rate) / stride) * stride;
  const end = Math.min(frameCount, frameAtOrAfter(req.endMs, rate));
  const indices: number[] = [];
  for (let i = first; i < end; i += stride) indices.push(i);
  if (indices.length === 0) return err(outOfRange(reelEndMs));
  return ok({
    indices,
    fps: rateOver(rate, stride),
    startMs: frameStartMs(rate, first),
    endMs: Math.min(req.endMs, reelEndMs),
  });
}

/**
 * Why a frame list cannot go to render (render documents `frames` only as ascending and
 * unique), or undefined when it can: non-empty, whole, strictly ascending, inside the reel.
 */
export function framesProblem(indices: readonly number[], frameCount: number): string | undefined {
  if (indices.length === 0) return 'no frames to draw';
  if (!indices.every(Number.isInteger)) return 'frames must be whole numbers';
  if (indices.some((frame, k) => k > 0 && frame <= (indices[k - 1] ?? frame))) {
    return 'frames must be strictly ascending';
  }
  const last = indices[indices.length - 1] ?? 0;
  if ((indices[0] ?? 0) < 0 || last >= frameCount) {
    return `frames must be inside the reel (0 … ${String(frameCount - 1)})`;
  }
  return undefined;
}
