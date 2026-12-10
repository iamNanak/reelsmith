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
