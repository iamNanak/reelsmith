import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { arrangement } from '../../../test/support/arrangement.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const versus = (data: Record<string, unknown>, layout: 'full-screen' | 'split' = 'full-screen') =>
  visualOf('versus', data, layout);
const sides = {
  left: { label: 'Agency', points: ['$2,000 a month', 'Two weeks'] },
  right: { label: 'Reelsmith', points: ['Free', 'Two minutes'] },
};
const visual = versus(sides);
const cards = (list: ReturnType<typeof frameAt>) =>
  ofKind(list, 'rect').filter((r) => r.fill === 'neutral');

describe('versus', () => {
  it('shows the left side first, then "vs" and the right side by the stressed word', () => {
    expect(texts(frameAt(visual, 1000))).toEqual(['Agency', '$2,000 a month', 'Two weeks']);
    const settled = frameAt(visual, SETTLE_AT_MS);
    expect(texts(settled)).toEqual([
      'Agency',
      '$2,000 a month',
      'Two weeks',
      'vs',
      'Reelsmith',
      'Free',
      'Two minutes',
    ]);
    expect(ofKind(settled, 'text').every((t) => (t.opacity ?? 1) === 1)).toBe(true);
  });

  it('puts the highlighted side name in the accent colour, the right one by default', () => {
    const accent = (v = visual) =>
      ofKind(frameAt(v, SETTLE_AT_MS), 'text')
        .filter((t) => t.color === 'accent')
        .map((t) => t.text);
    expect(accent()).toEqual(['Reelsmith']);
    expect(accent(versus({ ...sides, highlight: 'left' }))).toEqual(['Agency']);
  });

  it('stacks the sides on 9:16 and sets them side by side on 16:9', () => {
    expect(arrangement(cards(frameAt(visual, SETTLE_AT_MS)))).toBe('column');
    expect(arrangement(cards(frameAt(visual, SETTLE_AT_MS, '16:9')))).toBe('row');
  });

  it('works with names only', () => {
    const bare = versus({ left: { label: 'Old way' }, right: { label: 'New way' } });
    expect(validateVisual(bare)).toEqual([]);
    expect(texts(frameAt(bare, SETTLE_AT_MS))).toEqual(['Old way', 'vs', 'New way']);
  });

  it('validates the sides', () => {
    const four = { label: 'A', points: ['a', 'b', 'c', 'd'] };
    expect(validateVisual(versus({ ...sides, left: four }))[0]).toMatchObject({
      path: 'data.left.points',
      message: 'at most 3 points per side stay readable',
    });
    expect(validateVisual(versus({ left: sides.left }))[0]?.path).toBe('data.right');
    expect(validateVisual(versus({ ...sides, highlight: 'both' }))[0]?.message).toBe(
      'highlight must be "left" or "right"',
    );
  });

  it('reports three long points a side as too dense for a split', () => {
    const full = ['Two weeks to deliver', 'Three rounds of notes', 'A long contract'];
    const dense = versus(
      {
        title: 'Agency or app',
        left: { label: 'Agency', points: full },
        right: { label: 'App', points: full },
      },
      'split',
    );
    expect(validateVisual(dense).map((i) => i.code)).toContain('TOO_DENSE');
  });
});
