import type { RgbaFrame } from '../../ports/frame.port.js';
import type { Surface } from '../../ports/surface.port.js';
import type { LayerPass, PassContext } from './layer-pass.js';

/** The circle's white ring, as a share of the canvas width. */
const RING_SHARE = 0.012;

/**
 * The speaker inside a face-circle's disc (viz drew the backdrop and the disc): the frame's crop
 * round the face, scaled into the circle and ringed in white. The frame's alpha is the person
 * mask, so with a mask the speaker stands cut out on viz's disc; without one the crop is opaque.
 */
export class FaceCirclePass implements LayerPass {
  constructor(private readonly surface: Surface) {}

  render(frame: RgbaFrame, ctx: PassContext): void {
    const on = ctx.faceCircle;
    if (on === undefined) return;
    this.surface.drawImage({
      image: frame,
      src: on.src,
      dest: on.circle,
      opacity: 1,
      radiusPx: on.circle.width / 2,
      border: { color: '#ffffff', widthPx: Math.round(RING_SHARE * this.surface.width) },
      reuseKey: 'face-circle',
    });
  }
}
