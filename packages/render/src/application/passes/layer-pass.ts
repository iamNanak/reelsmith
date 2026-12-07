import type { Rect } from '../../domain/geometry.js';
import type { RgbaFrame } from '../../ports/frame.port.js';

/** What every pass knows about the output frame being drawn. */
export interface PassContext {
  /** Output frame index. */
  readonly index: number;
  /** Output time of the frame start, ms. */
  readonly atMs: number;
  /** The camera's view of the footage; undefined shows the whole frame. */
  readonly view: Rect | undefined;
}

/**
 * One layer of the frame (footage, cue, speaker, captions, visuals). Passes draw onto the
 * shared Surface in order; each has one job and one method.
 */
export interface LayerPass {
  render(frame: RgbaFrame, ctx: PassContext): void;
}
