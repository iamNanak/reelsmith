import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

/** A `to` this close past the end of the video is clamped to the end instead of refused. */
const END_TOLERANCE_SEC = 0.5;
const MIN_LENGTH_SEC = 1;

export interface RangeRequest {
  readonly fromSec?: number;
  readonly toSec?: number;
}

export interface SourceRange {
  readonly fromSec: number;
  readonly toSec: number;
}

function invalid(message: string, hint?: string): EngineError {
  return engineError(
    'LINK_RANGE_INVALID',
    message,
    hint ?? 'Use seconds (75) or mm:ss / h:mm:ss (1:15, 1:02:03), with from before to.',
  );
}

function parsePart(text: string): number | undefined {
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
}

function fromClock(parts: readonly string[]): number | undefined {
  // Only the seconds (last part) may have a decimal: "1:30.5" is fine, "1.5:30" is not.
  if (parts.slice(0, -1).some((p) => p.includes('.'))) return undefined;
  const values = parts.map(parsePart);
  if (values.some((v) => v === undefined) || parts.length > 3) return undefined;
  const nums = values as number[];
  const small = nums.slice(1);
  if (small.some((v) => v >= 60)) return undefined;
  return nums.reduce((total, v) => total * 60 + v, 0);
}

/** "75", "1:15", "1:02:03" or a number of seconds, as seconds. */
export function parseTimestamp(input: string | number): Result<number, EngineError> {
  const shown = String(input);
  const seconds = typeof input === 'number' ? input : fromClock(input.trim().split(':'));
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return err(invalid(`"${shown}" is not a time.`));
  }
  return ok(seconds);
}

function resolveBounds(request: RangeRequest, durationSec: number): SourceRange {
  const fromSec = request.fromSec ?? 0;
  const rawTo = request.toSec ?? durationSec;
  const toSec =
    rawTo > durationSec && rawTo <= durationSec + END_TOLERANCE_SEC ? durationSec : rawTo;
  return { fromSec, toSec };
}

function tooLong(): EngineError {
  return engineError(
    'LINK_TOO_LONG',
    'That part is too long to work on in one go.',
    'Pick a part shorter than 3 hours with from and to.',
  );
}

function boundsError(
  { fromSec, toSec }: SourceRange,
  durationSec: number,
): EngineError | undefined {
  if (fromSec < 0) return invalid('The start is before the beginning of the video.');
  if (toSec > durationSec) {
    return invalid(`The end is after the end of the video (${durationSec.toFixed(1)} s).`);
  }
  if (toSec - fromSec < MIN_LENGTH_SEC) {
    return invalid('The part must be at least 1 second long, with from before to.');
  }
  return undefined;
}

/**
 * Checks a requested part of a video against its real length and the maximum the engine will
 * take. No range gives `undefined` (the whole video) unless it is over the maximum.
 */
export function checkRange(
  request: RangeRequest,
  durationSec: number,
  maxSourceSec: number,
): Result<SourceRange | undefined, EngineError> {
  if (request.fromSec === undefined && request.toSec === undefined) {
    return durationSec > maxSourceSec ? err(tooLong()) : ok(undefined);
  }
  const range = resolveBounds(request, durationSec);
  const problem = boundsError(range, durationSec);
  if (problem !== undefined) return err(problem);
  if (range.toSec - range.fromSec > maxSourceSec) return err(tooLong());
  return ok(range);
}

function label(sec: number): string {
  const rounded = Math.round(sec * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** A file-name part such as "60-80": no colons, one decimal at most. */
export function rangeLabel(fromSec: number, toSec: number): string {
  return `${label(fromSec)}-${label(toSec)}`;
}
