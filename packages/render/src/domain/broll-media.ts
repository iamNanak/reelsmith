/** What the engine knows about one B-roll file; the same shape as encode's `BrollMediaFacts`. */
export interface BrollMedia {
  readonly kind: 'image' | 'video';
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly durationMs?: number;
}

/** B-roll facts by B-roll id. */
export type BrollMediaMap = Readonly<Record<string, BrollMedia>>;
