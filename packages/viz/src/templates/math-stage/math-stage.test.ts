import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { STAGE_BACKDROP_REF } from '../../domain/stage.js';
import { frameAt, ofKind, texts, visualOf } from '../../../test/support/frames.js';

// Test words w0..w5 are spoken 300 ms apart from 1 s: w1 at 1.3 s, w3 at 1.9 s, w5 at 2.5 s.
const visual = visualOf('math-stage', { lines: ['w1 apples', 'w3 shared', 'w5 = 2 each'] });

describe('math-stage', () => {
  it('builds each line as its first word is spoken', () => {
    expect(texts(frameAt(visual, 1200))).toEqual([]);
    expect(texts(frameAt(visual, 1700))).toEqual(['w1 apples']);
    expect(texts(frameAt(visual, 2100))).toEqual(['w1 apples', 'w3 shared']);
    expect(texts(frameAt(visual, 2600))).toEqual(['w1 apples', 'w3 shared', 'w5 = 2 each']);
  });

  it('draws the result last, centred, bold and in the accent colour, below the others', () => {
    const lines = ofKind(frameAt(visual, 2600), 'text');
    const result = lines.at(-1);
    expect(lines.map((l) => l.color)).toEqual(['text', 'text', 'accent']);
    expect(result?.align).toBe('center');
    expect(result?.font.sizePx).toBeGreaterThan(lines[1]?.font.sizePx ?? Infinity);
    expect(lines.map((l) => l.y)).toEqual([...lines.map((l) => l.y)].sort((a, b) => a - b));
  });

  it('spreads lines whose first word is not heard evenly over the entry', () => {
    const unheard = visualOf('math-stage', { lines: ['1,200,000 images', '= 200 a second'] });
    expect(texts(frameAt(unheard, 1100))).toEqual(['1,200,000 images']);
    expect(texts(frameAt(unheard, 2600))).toEqual(['1,200,000 images', '= 200 a second']);
  });

  it('sits full-screen over the blurred speaker frame under a dark scrim', () => {
    const items = frameAt(visual, 2600).items;
    expect(items[0]).toMatchObject({ kind: 'image', ref: STAGE_BACKDROP_REF, x: 0, y: 0 });
    expect(items[1]).toMatchObject({ kind: 'rect', fill: '#000000b3' });
  });

  it('keeps the plate on behind-speaker, without the stage', () => {
    const behind = visualOf('math-stage', { lines: ['w1 a', 'w5 b'] }, 'behind-speaker');
    expect(ofKind(frameAt(behind, 2600), 'image')).toEqual([]);
  });

  it('needs 2 to 4 lines', () => {
    const one = validateVisual(visualOf('math-stage', { lines: ['only'] }));
    expect(one[0]).toMatchObject({ code: 'SLOT_INVALID', path: 'data.lines' });
    const five = validateVisual(visualOf('math-stage', { lines: ['a', 'b', 'c', 'd', 'e'] }));
    expect(five[0]?.message).toBe('at most 4 lines stay readable');
  });
});
