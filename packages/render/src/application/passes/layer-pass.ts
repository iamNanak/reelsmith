import type { Rect } from '../../domain/geometry.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { FrameBand } from '../../ports/surface.port.js';

/** What every pass knows about the output frame being drawn. */
export interface PassContext {
  /** Output frame index. */
  readonly index: number;
  /** Output time of the frame start, ms. */
  readonly atMs: number;
  /** The camera's view of the footage; undefined shows the whole frame. */
  readonly view: Rect | undefined;
  /**
   * Set while a split visual is on screen: the footage rows the speaker half shows. The camera
   * holds still, and the cue and the speaker cut-out are not drawn (the visual half covers them).
   */
  readonly split?: FrameBand;
}

/**
 * One layer of the frame (footage, cue, speaker, captions, visuals). Passes draw onto the
 * shared Surface in order; each has one job and one method.
 */
export interface LayerPass {
  render(frame: RgbaFrame, ctx: PassContext): void;
}
