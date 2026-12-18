import { hasTransparency } from '../../domain/mask-check.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { Surface } from '../../ports/surface.port.js';
import type { LayerPass, PassContext } from './layer-pass.js';

/** One white pixel, stretched over the frame: the default stage backdrop. */
const WHITE = { width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) };

/**
 * The footage, opaque, through the camera view. During a split only the speaker half is
 * footage; the top half is cleared first so no earlier frame can ever show through it.
 */
export class FootagePass implements LayerPass {
  constructor(private readonly surface: Surface) {}

  render(frame: RgbaFrame, ctx: PassContext): void {
    // A B-roll picture covers every pixel this frame: no footage cost, and nothing shows through.
    // So does a face-circle's backdrop (viz draws it opaque over the whole frame).
    if (ctx.broll?.coversFrame === true || ctx.faceCircle !== undefined) {
      this.surface.clear();
      return;
    }
    if (ctx.split === undefined && ctx.stage !== undefined) {
      this.drawBackdrop(frame, ctx.stage);
      return;
    }
    if (ctx.split === undefined) {
      this.surface.drawFrame(frame, ctx.view);
      return;
    }
    this.surface.clear();
    this.surface.drawFrameBand(frame, ctx.split);
  }

  private drawBackdrop(frame: RgbaFrame, stage: NonNullable<PassContext['stage']>): void {
    const { width, height } = this.surface;
    const dest = { x: 0, y: 0, width, height };
    if (!stage.blur || stage.backdrop !== undefined) {
      this.surface.clear();
      this.surface.drawImage({ image: stage.backdrop ?? WHITE, dest, opacity: 1 });
      return;
    }
    if (this.surface.drawBlurredFrame === undefined) this.surface.clear();
    else this.surface.drawBlurredFrame(frame, stage.look);
  }
}

/**
 * The speaker cut-out (footage blended by its person mask) over the cue, through the SAME
 * camera view as the footage so the two always line up. Counts frames that should have had a
 * mask but arrived fully opaque.
 *
 * With no camera view and nothing drawn under the speaker this frame, the cut-out would blend
 * the frame's own pixels over the identical opaque footage. Where that changes no byte (arm64
 * Skia; the composition root probes it, 0006 point 7) `skipOverOwnFootage` skips the
 * full-frame redraw; elsewhere it is drawn as always. With a view it is always drawn: the
 * footage and the cut-out are resampled separately.
 */
export interface SpeakerPassOptions {
  /** False skips the masked speaker pass for the whole render. */
  readonly maskReady: boolean;
  /** Skip the redraw when it would only blend the frame over itself (see above). */
  readonly skipOverOwnFootage: boolean;
}

/**
 * No full-frame cut-out this frame: a split's visual half covers it, a B-roll covers the frame,
 * or a face-circle has FaceCirclePass draw the speaker into its disc instead.
 */
function notHere(ctx: PassContext): boolean {
  const covered = ctx.split !== undefined || ctx.broll?.coversFrame === true;
  return covered || ctx.faceCircle !== undefined;
}

export class SpeakerPass implements LayerPass {
  private misses = 0;

  constructor(
    private readonly surface: Surface,
    private readonly options: SpeakerPassOptions,
  ) {}

  get maskMisses(): number {
    return this.misses;
  }

  render(frame: RgbaFrame, ctx: PassContext): void {
    if (!this.options.maskReady || notHere(ctx)) return;
    if (!hasTransparency(frame.data)) {
      this.misses += 1;
      return;
    }
    // On a stage the speaker always moves off their own footage, so it is always drawn.
    if (ctx.stage !== undefined) {
      this.surface.drawMasked(frame, ctx.stage.view);
      return;
    }
    const overOwnFootage = ctx.view === undefined && !ctx.marks.drawnUnderSpeaker;
    if (overOwnFootage && this.options.skipOverOwnFootage) return;
    this.surface.drawMasked(frame, ctx.view);
  }
}
