import { canvasSize, type Canvas } from '@reelsmith/schema';
import { captionBandFor } from '../domain/caption-band.js';
import type { CaptionDesign } from '../domain/caption-paint.js';
import { designSizeOf } from '../domain/frame-layout.js';
import type { Rect } from '../domain/geometry.js';
import { resolveCaptionDesign } from './resolve-caption-design.js';
import type { StyleSource } from '../ports/style-source.port.js';

/** A style's caption band on a canvas; undefined when the style cannot be read. */
export type StyleCaptionBand = (styleId: string, canvas: Canvas) => Promise<Rect | undefined>;

/**
 * The caption band render uses for a style: its captions.json (else `fallback`) laid out on
 * its template's design canvas, as prepareRender and the render job do.
 */
export function createStyleCaptionBand(deps: {
  readonly styles: StyleSource;
  readonly fallback: CaptionDesign;
}): StyleCaptionBand {
  return async (styleId, canvas) => {
    const style = await deps.styles.readStyle(styleId);
    if (!style.ok) return undefined;
    return captionBandFor(canvasSize(canvas), {
      designSize: designSizeOf(style.value.template, canvasSize('9:16')),
      design: resolveCaptionDesign(style.value.captions, deps.fallback, {}),
    });
  };
}
