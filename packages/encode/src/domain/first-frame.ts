import type { FrameRate } from '@reelsmith/schema';

/*
 * Where a file's first video frame sits on the shared frame grid. The full render numbers grid
 * frames from that first frame (fps starts there); a window seeks with `-copyts`, so it keeps
 * frames by grid `pts` and needs this offset to land on the same frames (frame-window.ts).
 */

/** ffprobe: the first decoded video frame's time and the file's start time, as JSON. */
export function firstFrameArgs(path: string): string[] {
  return [
    ...['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1'],
    ...['-show_entries', 'frame=best_effort_timestamp_time:format=start_time'],
    ...['-of', 'json', path],
  ];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** A seconds string ffprobe printed, or undefined when absent or not a number. */
function seconds(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parsed(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json);
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

/**
 * Grid frames from the file's start to its first video frame:
 * round((frame time − start time) × num / den). 0 when ffprobe gave no frame time.
 */
export function gridOffset(json: string, rate: FrameRate): number {
  const facts = parsed(json);
  const frames = Array.isArray(facts.frames) ? (facts.frames as unknown[]) : [];
  const first: unknown = frames[0];
  const frameSec = seconds(isRecord(first) ? first.best_effort_timestamp_time : undefined);
  if (frameSec === undefined) return 0;
  const format = isRecord(facts.format) ? facts.format : {};
  const startSec = seconds(format.start_time) ?? 0;
  return Math.round(((frameSec - startSec) * rate.num) / rate.den);
}
