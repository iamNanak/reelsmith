import type { EngineError, FrameRate, Result } from '@reelsmith/schema';
import type { Rect } from '../domain/geometry.js';

/**
 * The frame ports from decision 0003. encode exports the same shapes without importing render;
 * the mcp container passes encode's objects here, so `tsc` fails if the two drift apart.
 */
export interface RgbaFrame {
  readonly width: number;
  readonly height: number;
  /** Unpremultiplied RGBA, row by row. Alpha is the person mask (255 without one). */
  readonly data: Uint8Array;
  /** Set by encode's auto-reframe: where this frame was cut from. Absent → the centre crop. */
  readonly crop?: FrameCrop;
}

/**
 * The source display frame was scaled to `width`×`height` (cover fit), then cropped to the
 * canvas at (`x`, `y`). Points given as fractions of the source map through this.
 */
export interface FrameCrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Set for a barred clip encode blur-filled: the sharp picture's rect on the canvas. */
  readonly picture?: Rect;
}

export interface FrameSource {
  readonly frameRate: FrameRate;
  readonly frameCount: number;
  /**
   * The frames in order. With `only` (ascending output frame numbers): just those frames,
   * byte-equal to the same frames of the full run (a draft window).
   */
  frames(only?: readonly number[]): AsyncIterable<RgbaFrame>;
  /**
   * Every output frame's crop, index for index, before any frame streams: the same numbers
   * each frame's `crop` carries. Render places the captions and cues from the face before
   * the first frame, so it needs them up front. Undefined, or no method: the centre crop.
   */
  crops?(): Promise<readonly FrameCrop[] | undefined>;
}

export interface FrameSink {
  /** Resolves when accepted (backpressure). The sink may keep `frame`; never reuse it. */
  write(frame: Uint8Array): Promise<void>;
  close(): Promise<Result<{ outputPath: string }, EngineError>>;
  abort(): Promise<void>;
}
