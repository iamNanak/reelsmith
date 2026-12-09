import { canvasSize, type Canvas } from '@reelsmith/schema';
import { captionBandFor } from '../domain/caption-band.js';
import type { CaptionDesign } from '../domain/caption-paint.js';
import { designSizeOf } from '../domain/frame-layout.js';
import type { Rect } from '../domain/geometry.js';
import { resolveStyleCaptionDesign, type CaptionChoice } from './resolve-caption-design.js';
import type { StyleSource } from '../ports/style-source.port.js';

/**
 * A style's caption band on a canvas, for the plan's preset and tweaks when given (else the
 * style's default preset); undefined when the style cannot be read. An unknown preset gives the
 * default band: plan checks report it.
 */
export type StyleCaptionBand = (
  styleId: string,
  canvas: Canvas,
  captions?: CaptionChoice,
) => Promise<Rect | undefined>;

/**
 * The caption band render uses for a style: its captions.json (else `fallback`) with the
 * plan's choice, laid out on its template's design canvas, as the render job does.
 */
export function createStyleCaptionBand(deps: {
  readonly styles: StyleSource;
  readonly fallback: CaptionDesign;
}): StyleCaptionBand {
  return async (styleId, canvas, captions = {}) => {
    const style = await deps.styles.readStyle(styleId);
    if (!style.ok) return undefined;
    return captionBandFor(canvasSize(canvas), {
      designSize: designSizeOf(style.value.template, canvasSize('9:16')),
      design: resolveStyleCaptionDesign(style.value, deps.fallback, captions).design,
    });
  };
}
