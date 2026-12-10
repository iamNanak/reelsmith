import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

type Layout = 'lower-plate' | 'full-screen' | 'split';
const list = (data: Record<string, unknown>, layout: Layout = 'lower-plate') =>
  visualOf('short-list', data, layout);
const visual = list({ items: ['Hook fast', 'Cut pauses', 'Ask a question'] });

describe('short-list', () => {
  it('builds in one item at a time and has every item in by the stressed word', () => {
    expect(texts(frameAt(visual, 1000))).toEqual(['Hook fast']);
    const settled = frameAt(visual, SETTLE_AT_MS);
    expect(texts(settled)).toEqual(['Hook fast', 'Cut pauses', 'Ask a question']);
    expect(ofKind(settled, 'text').every((t) => (t.opacity ?? 1) === 1)).toBe(true);
  });

  it('highlights the newest item only', () => {
    expect(ofKind(frameAt(visual, 1000), 'path').map((p) => p.fill)).toEqual(['accent']);
    expect(ofKind(frameAt(visual, SETTLE_AT_MS), 'path').map((p) => p.fill)).toEqual([
      'neutral',
      'neutral',
      'accent',
    ]);
  });

  it('fits a lower plate with a title and three items on 9:16', () => {
    const titled = list({ title: 'What works', items: ['Hook fast', 'Cut pauses', 'Ask'] });
    expect(validateVisual(titled)).toEqual([]);
    expect(validateVisual(titled, { size: canvasSize('16:9') })).toEqual([]);
  });

  it('reports too many long items for a lower plate', () => {
    const long = list({
      title: 'What works',
      items: [
        'Write a hook in one second',
        'Cut every pause you can find',
        'Ask a question at the end',
      ],
    });
    expect(validateVisual(long).map((i) => i.code)).toContain('TOO_DENSE');
    expect(validateVisual(list(long.data, 'full-screen'))).toEqual([]);
  });

  it('allows 2 to 4 short items', () => {
    expect(validateVisual(list({ items: ['One'] }))[0]?.message).toBe(
      'needs at least 2 items (use key-word for one)',
    );
    const five = ['a', 'b', 'c', 'd', 'e'];
    expect(validateVisual(list({ items: five }))[0]).toMatchObject({
      path: 'data.items',
      message: 'at most 4 items fit beside the speaker',
    });
    const long = validateVisual(list({ items: ['a', 'x'.repeat(29)] }))[0];
    expect(long?.path).toBe('data.items[1]');
  });
});
