import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const visual = visualOf('line-reveal', {
  unit: '$',
  points: [
    { x: 2020, y: 10 },
    { x: 2022, y: 40 },
    { x: 2024, y: 125_000 },
  ],
});

describe('line-reveal', () => {
  it('draws the line left to right by trimming the path', () => {
    const line = (t: number) =>
      ofKind(frameAt(visual, t), 'path').find((p) => p.trim !== undefined);
    expect(line(1100)?.trim?.end).toBeLessThan(1);
    expect(line(SETTLE_AT_MS)?.trim).toEqual({ start: 0, end: 1 });
    expect(line(SETTLE_AT_MS)?.stroke?.color).toBe('accent');
  });

  it('shows the end value once the line lands, rounded for speech, with the first and last x', () => {
    expect(texts(frameAt(visual, 1100))).not.toContain('$125K');
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual(['2020', '2024', '$125K']);
  });

  it('needs points in increasing x order', () => {
    const backwards = visualOf('line-reveal', {
      points: [
        { x: 2, y: 1 },
        { x: 1, y: 2 },
      ],
    });
    expect(validateVisual(backwards)[0]).toMatchObject({
      code: 'SLOT_INVALID',
      path: 'data.points',
    });
  });
});
