import { estimateTextWidth } from '../../domain/text-fit.js';

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * The text when it fits `maxWidth`, else "…" plus the longest tail that fits, so the end of a
 * long query (where the caret is) stays visible. Cuts only between grapheme clusters.
 */
export function queryTail(text: string, sizePx: number, maxWidth: number): string {
  if (estimateTextWidth(text, sizePx) <= maxWidth) return text;
  const clusters = [...GRAPHEMES.segment(text)].map((part) => part.segment);
  for (let from = 1; from < clusters.length; from += 1) {
    const candidate = `…${clusters.slice(from).join('')}`;
    if (estimateTextWidth(candidate, sizePx) <= maxWidth) return candidate;
  }
  return '…';
}
