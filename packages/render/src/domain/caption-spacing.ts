import type { CaptionLayoutOptions } from './caption-layout.js';
import { captionTextArea, type CaptionLook } from './caption-paint.js';
import { popStrokePx, type SpacedPop } from './caption-pop.js';
import type { TranslationLayoutOptions } from './caption-translation-layout.js';
import { translationTextArea } from './caption-translation-paint.js';

/**
 * How a caption look is laid out: the text area's width, the sizes, the case and, for a pop look
 * with spacing `full`, the peak each word is given room for. Pure.
 */

/** The peak layout makes room for; undefined unless the look pops with spacing `full`. */
function spacedPop(look: CaptionLook): SpacedPop | undefined {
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

/** The translation's layout options on `look`; undefined when the look draws no translation. */
export function translationLayoutOptions(look: CaptionLook): TranslationLayoutOptions | undefined {
  const { translation } = look;
  if (translation === undefined) return undefined;
  return {
    maxWidth: translationTextArea(look).width,
    fontPx: translation.fontPx,
    minFontPx: translation.minFontPx,
    maxLines: translation.maxLines,
    uppercase: translation.uppercase,
  };
}
