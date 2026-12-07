/**
 * Text sizing without font metrics. Widths are estimated from an average glyph width, a little
 * on the wide side, so text sized here never overflows its box in practice.
 */

const AVG_GLYPH_WIDTH = 0.58;
const WIDE_GLYPH = /[MWmw@%₹€£$]/u;

/** Estimated width in px of one line of text. */
export function estimateTextWidth(text: string, sizePx: number): number {
  let units = 0;
  for (const char of text) {
    if (char === ' ') units += 0.3;
    else if (WIDE_GLYPH.test(char)) units += 0.85;
    else units += AVG_GLYPH_WIDTH;
  }
  return units * sizePx;
}

export interface FitTextOptions {
  readonly text: string;
  readonly maxWidth: number;
  readonly preferredPx: number;
  readonly minPx: number;
  readonly maxLines?: number;
}

export interface FittedText {
  readonly lines: readonly string[];
  readonly sizePx: number;
  /** False when the text only fits by cutting it short; validation reports this. */
  readonly fits: boolean;
}

function wrapWords(text: string, maxWidth: number, sizePx: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/u).filter((w) => w !== '')) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (current !== '' && estimateTextWidth(candidate, sizePx) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current !== '') lines.push(current);
  return lines;
}

function fitsIn(lines: readonly string[], options: FitTextOptions, sizePx: number): boolean {
  const maxLines = options.maxLines ?? 1;
  return (
    lines.length <= maxLines &&
    lines.every((line) => estimateTextWidth(line, sizePx) <= options.maxWidth)
  );
}

function shorten(lines: readonly string[], options: FitTextOptions, sizePx: number): string[] {
  const kept = lines.slice(0, options.maxLines ?? 1);
  const lastIndex = kept.length - 1;
  let last = kept[lastIndex] ?? '';
  while (last.length > 1 && estimateTextWidth(`${last}…`, sizePx) > options.maxWidth) {
    last = last.slice(0, -1);
  }
  kept[lastIndex] = `${last.trimEnd()}…`;
  return kept;
}

/** Sizes to try, largest first: every 2 px from preferred down, ending exactly at min. */
function candidateSizes(preferredPx: number, minPx: number): number[] {
  const sizes: number[] = [];
  for (let size = Math.round(preferredPx); size > minPx; size -= 2) sizes.push(size);
  sizes.push(minPx);
  return sizes;
}

/**
 * Largest size from preferredPx down to minPx at which the text fits in maxLines lines of
 * maxWidth. Never goes below minPx (the 4% rule); text that still does not fit is shortened
 * with an ellipsis and `fits` is false.
 */
export function fitText(options: FitTextOptions): FittedText {
  const minPx = Math.ceil(options.minPx);
  for (const sizePx of candidateSizes(options.preferredPx, minPx)) {
    const lines = wrapWords(options.text, options.maxWidth, sizePx);
    if (fitsIn(lines, options, sizePx)) return { lines, sizePx, fits: true };
  }
  const lines = wrapWords(options.text, options.maxWidth, minPx);
  return { lines: shorten(lines, options, minPx), sizePx: minPx, fits: false };
}

/** Line height used for stacked lines of text. */
export function lineHeight(sizePx: number): number {
  return Math.round(sizePx * 1.15);
}
