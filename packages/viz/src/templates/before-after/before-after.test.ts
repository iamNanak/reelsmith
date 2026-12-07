import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const visual = visualOf('before-after', {
  unit: 'hours',
  before: { label: 'By hand', value: 6 },
  after: { label: 'With AI', value: 0.5 },
});

describe('before-after', () => {
  it('shows the before state first, then wipes in the after state', () => {
    expect(texts(frameAt(visual, 900))).toEqual(['By hand', '6 hours']);
    const mid = ofKind(frameAt(visual, 1600), 'rect');
    const afterCard = mid.find((r) => r.fill === 'accent' && r.opacity === 0.2);
    expect(afterCard).toBeDefined();
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual([
      'By hand',
      '6 hours',
      'With AI',
      '0.5 hours',
    ]);
  });

  it('draws images when given instead of numbers', () => {
    const images = visualOf('before-after', {
      before: { label: 'Before', image: 'stills/before.jpg' },
      after: { label: 'After', image: 'stills/after.jpg' },
    });
    expect(ofKind(frameAt(images, SETTLE_AT_MS), 'image').map((i) => i.ref)).toEqual([
      'stills/before.jpg',
      'stills/after.jpg',
    ]);
  });

  it('needs a value or an image on each side', () => {
    const issues = validateVisual(
      visualOf('before-after', { before: { label: 'A' }, after: { label: 'B', value: 1 } }),
    );
    expect(issues[0]).toMatchObject({
      code: 'SLOT_INVALID',
      path: 'data.before',
      message: 'give a value or an image',
    });
  });
});
