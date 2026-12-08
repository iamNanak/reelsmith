import { hasTransparency } from '../../domain/mask-check.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { Surface } from '../../ports/surface.port.js';
import type { LayerPass, PassContext } from './layer-pass.js';

/**
 * The footage, opaque, through the camera view. During a split only the speaker half is
 * footage; the top half is cleared first so no earlier frame can ever show through it.
 */
export class FootagePass implements LayerPass {
  constructor(private readonly surface: Surface) {}

  render(frame: RgbaFrame, ctx: PassContext): void {
    if (ctx.split === undefined) {
      this.surface.drawFrame(frame, ctx.view);
      return;
    }
    this.surface.clear();
    this.surface.drawFrameBand(frame, ctx.split);
  }
}

/**
 * The speaker cut-out (footage blended by its person mask) over the cue, through the SAME
 * camera view as the footage so the two always line up. Counts frames that should have had a
 * mask but arrived fully opaque.
 *
 * With no camera view and nothing drawn under the speaker this frame, the cut-out would blend
 * the frame's own pixels over the identical opaque footage, which changes no byte (the Surface
 * contract checks it for every value and alpha), so the full-frame redraw is skipped. With a
 * view it is still drawn: the footage and the cut-out are resampled separately.
 */
export class SpeakerPass implements LayerPass {
  private misses = 0;

  constructor(
    private readonly surface: Surface,
    private readonly maskReady: boolean,
  ) {}

  get maskMisses(): number {
    return this.misses;
  }

  render(frame: RgbaFrame, ctx: PassContext): void {
    if (!this.maskReady || ctx.split !== undefined) return;
    if (!hasTransparency(frame.data)) {
      this.misses += 1;
      return;
    }
    if (ctx.view === undefined && !ctx.marks.drawnUnderSpeaker) return;
    this.surface.drawMasked(frame, ctx.view);
  }
}
