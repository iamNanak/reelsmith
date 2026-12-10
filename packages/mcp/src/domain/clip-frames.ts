import type { ClipRecord } from './clip-record.js';

export interface FrameTime {
  readonly atMs: number;
  /** The shot it belongs to, when the clip's shots are known. */
  readonly shot?: number;
}

/**
 * Times to show for a clip: its shots' keyframes inside it, else evenly spread frames; never
 * more than `max`, spread over the clip when there are more keyframes than that.
 */
export function clipFrameTimes(
  clip: Pick<ClipRecord, 'startMs' | 'endMs'>,
  keyframes: readonly { atMs: number; shot: number }[],
  max: number,
): FrameTime[] {
  const inside = keyframes.filter((k) => k.atMs >= clip.startMs && k.atMs < clip.endMs);
  if (inside.length === 0) {
    const count = Math.min(max, 4);
    const step = (clip.endMs - clip.startMs) / count;
    return Array.from({ length: count }, (_, i) => ({
      atMs: Math.round(clip.startMs + step * (i + 0.5)),
    }));
  }
  if (inside.length <= max) return inside.map((k) => ({ atMs: k.atMs, shot: k.shot }));
  const step = inside.length / max;
  return Array.from({ length: max }, (_, i) => inside[Math.floor(i * step)])
    .filter((k) => k !== undefined)
    .map((k) => ({ atMs: k.atMs, shot: k.shot }));
}
