import { describe, expect, it } from 'vitest';
import { estimateTextWidth } from '../../domain/text-fit.js';
import { queryTail } from './query-tail.js';

const clusters = (text: string): string[] =>
  [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(
    (part) => part.segment,
  );

describe('queryTail', () => {
  it('keeps text that fits', () => {
    expect(queryTail('best ai agent', 40, 2000)).toBe('best ai agent');
  });

  it('cuts a long query to an ellipsis and a tail that fits', () => {
    const text = 'how do i turn one raw phone clip into a finished reel';
    const max = estimateTextWidth(text, 40) * 0.5;
    const tail = queryTail(text, 40, max);
    expect(tail.startsWith('…')).toBe(true);
    expect(estimateTextWidth(tail, 40)).toBeLessThanOrEqual(max);
    expect(text.endsWith(tail.slice(1))).toBe(true);
    expect(tail.length).toBeGreaterThan(1);
  });

  it('never splits a grapheme cluster', () => {
    const text = 'नमस्ते दुनिया कैसे हैं आप सब लोग';
    const max = estimateTextWidth(text, 40) * 0.6;
    const tail = queryTail(text, 40, max);
    const kept = clusters(tail.slice(1));
    expect(kept.length).toBeGreaterThan(0);
    expect(clusters(text).slice(-kept.length)).toEqual(kept);
  });

  it('falls back to the ellipsis when nothing fits', () => {
    expect(queryTail('long text here', 40, 1)).toBe('…');
  });
});
