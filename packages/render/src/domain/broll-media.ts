/** What the engine knows about one B-roll file; the same shape as encode's `BrollMediaFacts`. */
export interface BrollMedia {
  readonly kind: 'image' | 'video';
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly durationMs?: number;
  /** Video only: frames per second. */
  readonly fps?: { readonly num: number; readonly den: number };
  /** A GIF, WebP or APNG with more than one frame. */
  readonly animated?: true;
  /** HLG or PQ transfer. */
  readonly hdr?: true;
}

/** B-roll facts by B-roll id. */
export type BrollMediaMap = Readonly<Record<string, BrollMedia>>;

/** One frame of a clip when its frame rate is unknown. */
const UNKNOWN_FRAME_MS = 100;

/** How long one frame of the clip lasts: 1000·den/num, or 100 ms when the rate is unknown. */
export function clipFrameMs(media: BrollMedia): number {
  const { fps } = media;
  return fps === undefined || fps.num <= 0 ? UNKNOWN_FRAME_MS : (1000 * fps.den) / fps.num;
}

/**
 * The latest trim that still leaves one whole frame to read: FFmpeg's accurate seek drops a
 * frame that starts before the trim, so a trim inside the last frame would read nothing.
 */
export function playableTrimMs(media: BrollMedia, trimStartMs: number): number {
  if (media.durationMs === undefined) return trimStartMs;
  return Math.min(trimStartMs, Math.max(0, media.durationMs - clipFrameMs(media)));
}
