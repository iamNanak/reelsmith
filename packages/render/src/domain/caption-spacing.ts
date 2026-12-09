import type { CaptionLayoutOptions } from './caption-layout.js';
import { captionTextArea, type CaptionLook } from './caption-paint.js';
import { popStrokePx, type SpacedPop } from './caption-pop.js';

/**
 * How a caption look is laid out: the text area's width, the sizes, the case and, for a pop look
 * with spacing `full`, the peak each word is given room for. Pure.
 */

/** The peak layout makes room for; undefined unless the look pops with spacing `full`. */
export function spacedPop(look: CaptionLook): SpacedPop | undefined {
  const { highlight } = look;
  if (highlight.kind !== 'pop' || highlight.spacing !== 'full') return undefined;
  return { peak: highlight.scale, strokePx: popStrokePx(look) };
}

/** The layout options for `look` (page building and page layout use the same ones). */
export function captionLayoutOptions(look: CaptionLook): CaptionLayoutOptions {
  const pop = spacedPop(look);
  return {
    maxWidth: captionTextArea(look).width,
    fontPx: look.fontPx,
    minFontPx: look.minFontPx,
    uppercase: look.uppercase,
    ...(pop === undefined ? {} : { pop }),
  };
}
