import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const data = {
  title: 'Monthly cost',
  unit: 'USD',
  items: [
    { label: 'Agency', value: 2000 },
    { label: 'Freelancer', value: 600 },
    { label: 'Our tool', value: 29, highlight: true },
  ],
};
const visual = visualOf('comparison-bars', data);

describe('comparison-bars', () => {
  it('grows the bars to their values by the stressed word, longest for the largest', () => {
    const settled = ofKind(frameAt(visual, SETTLE_AT_MS), 'rect').slice(1);
    const growing = ofKind(frameAt(visual, 1200), 'rect').slice(1);
    expect(settled.map((r) => r.width)).toEqual(
      [...settled.map((r) => r.width)].sort((a, b) => b - a),
    );
    expect(growing[0]?.width ?? 0).toBeLessThan(settled[0]?.width ?? 0);
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual([
      'Monthly cost',
      'Agency',
      '$2,000',
      'Freelancer',
      '$600',
      'Our tool',
      '$29',
    ]);
  });

  it('draws only the highlighted bar in the accent colour', () => {
    const bars = ofKind(frameAt(visual, SETTLE_AT_MS), 'rect').slice(1);
    expect(bars.map((b) => b.fill)).toEqual(['neutral', 'neutral', 'accent']);
  });

  it('highlights the largest bar when none is marked', () => {
    const plain = visualOf('comparison-bars', {
      items: [
        { label: 'A', value: 1 },
        { label: 'B', value: 5 },
      ],
    });
    const bars = ofKind(frameAt(plain, SETTLE_AT_MS), 'rect').slice(1);
    expect(bars.map((b) => b.fill)).toEqual(['neutral', 'accent']);
  });

  it('allows at most 5 bars and one highlight', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ label: `Item ${String(i)}`, value: i }));
    expect(validateVisual(visualOf('comparison-bars', { items: six }))[0]).toMatchObject({
      code: 'SLOT_INVALID',
      path: 'data.items',
      message: 'at most 5 bars stay readable on a phone',
    });
    const two = data.items.map((item) => ({ ...item, highlight: true }));
    expect(validateVisual(visualOf('comparison-bars', { items: two }))[0]?.code).toBe(
      'TOO_MANY_HIGHLIGHTS',
    );
  });

  it('flags labels too long to read and bars too dense for the area', () => {
    const long = visualOf('comparison-bars', {
      items: [
        { label: 'A very long label here!!', value: 1 },
        { label: 'B', value: 2 },
      ],
    });
    expect(validateVisual(long).map((i) => i.code)).toContain('TEXT_TOO_LONG');
    const five = Array.from({ length: 5 }, (_, i) => ({
      label: `Item ${String(i)}`,
      value: i + 1,
    }));
    const dense = visualOf(
      'comparison-bars',
      { title: 'A title that wraps onto two lines', items: five },
      'behind-speaker',
    );
    expect(validateVisual(dense).map((i) => i.code)).toContain('TOO_DENSE');
  });
});
