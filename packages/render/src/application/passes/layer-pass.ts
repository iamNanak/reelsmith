import type { FrameView, Rect } from '../../domain/geometry.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { BlurLook, FrameBand, RgbaImage } from '../../ports/surface.port.js';

/** What passes note about the frame while drawing it, read by later passes. */
interface FrameMarks {
  /**
   * Set by a pass that drew between the footage and the speaker (a cue, a behind-speaker
   * visual). Without it the speaker cut-out would only repaint the footage's own pixels.
   */
  drawnUnderSpeaker: boolean;
}

/** What every pass knows about the output frame being drawn. */
export interface PassContext {
  /** Output frame index. */
  readonly index: number;
  /** Output time of the frame start, ms. */
  readonly atMs: number;
  /** The camera's view of the footage; undefined shows the whole frame. */
  readonly view: FrameView | undefined;
  /**
   * Set while a split visual is on screen: the footage rows the speaker half shows. The camera
   * holds still, and the cue and the speaker cut-out are not drawn (the visual half covers them).
   */
  readonly split?: FrameBand;
  /**
   * Set only when the render has B-roll (decision 0014). `hidesBackCues` while a covering layout
   * (full, fit, split, cutout) is on screen; `coversFrame` while an opaque full or fit picture
   * is at rest over the whole frame (also held under the next one's entry), so the footage and
   * the speaker are not drawn; `split` while a B-roll split is on screen.
   */
  readonly broll?: {
    readonly hidesBackCues: boolean;
    readonly coversFrame: boolean;
    readonly split: boolean;
  };
  /**
   * Set while a stage is on screen (and the person mask is ready): the speaker is drawn through
   * `view`, shrunk and placed, over plain white, or (opt-in `blur`) over `backdrop` (a blurred
   * picture) or their own frame blurred.
   */
  readonly stage?: {
    readonly view: FrameView;
    readonly blur: boolean;
    readonly backdrop: RgbaImage | undefined;
    readonly look: BlurLook;
    /** The top of the shrunk speaker's head, frame pixels; captions go above it. */
    readonly headTopY?: number;
  };
  /**
   * Set while a face-circle visual is on screen (never during a split): viz drew an opaque
   * backdrop and a disc at `circle` (canvas px); the speaker is drawn into it from `src` (frame
   * px, the crop round the face seen through `view`), not as footage or a full-frame cut-out.
   * Captions lift above the circle, but their text top stays below `boardBottom` (canvas y).
   */
  readonly faceCircle?: { readonly circle: Rect; readonly src: Rect; readonly boardBottom: number };
  /** Fresh for each frame. */
  readonly marks: FrameMarks;
}

/**
 * One layer of the frame (footage, cue, speaker, captions, visuals). Passes draw onto the
 * shared Surface in order; each has one job and one method.
 */
export interface LayerPass {
  render(frame: RgbaFrame, ctx: PassContext): void;
}
