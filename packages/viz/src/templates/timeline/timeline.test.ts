import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const visual = visualOf('timeline', {
  items: [
    { date: '2019', label: 'First video' },
    { date: '2021', label: '100K followers' },
    { date: '2026', label: 'Launched' },
  ],
});

describe('timeline', () => {
  it('draws the axis and reveals milestones as it reaches them', () => {
    const early = frameAt(visual, 1000);
    expect(texts(early)).toEqual(['2019', 'First video']);
    const axis = ofKind(frameAt(visual, SETTLE_AT_MS), 'path').find((p) => p.trim !== undefined);
    expect(axis?.trim).toEqual({ start: 0, end: 1 });
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual([
      '2019',
      'First video',
      '2021',
      '100K followers',
      '2026',
      'Launched',
    ]);
  });

  it('highlights the last milestone unless another is marked', () => {
    const dots = ofKind(frameAt(visual, SETTLE_AT_MS), 'path').filter((p) => p.fill !== undefined);
    expect(dots.map((d) => d.fill)).toEqual(['neutral', 'neutral', 'accent']);
  });

  it('stacks milestones on a tall frame and spreads them on a wide one', () => {
    const dots = (canvas: '9:16' | '16:9') =>
      ofKind(frameAt(visual, SETTLE_AT_MS, canvas), 'path').filter((p) => p.fill !== undefined);
    const tall = dots('9:16').map((d) => Number(/^M([\d.]+)/u.exec(d.d)?.[1]));
    const wide = dots('16:9').map((d) => Number(/^M([\d.]+)/u.exec(d.d)?.[1]));
    expect(new Set(tall).size).toBe(1);
    expect(new Set(wide).size).toBe(3);
  });

  it('flags two highlights', () => {
    const two = visualOf('timeline', {
      items: [
        { date: '1', label: 'a', highlight: true },
        { date: '2', label: 'b', highlight: true },
      ],
    });
    expect(validateVisual(two)[0]?.code).toBe('TOO_MANY_HIGHLIGHTS');
  });
});
