import { describe, expect, it } from 'vitest';
import type { DisplayList } from '../../index.js';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const visual = visualOf('hype-meter', { label: 'Hype', value: 90 });

/** The template's own rects: the wrapper's `background` backdrop is skipped. */
function ownRects(list: DisplayList): ReturnType<typeof ofKind<'rect'>> {
  return ofKind(list, 'rect').filter((r) => r.fill !== 'background');
}

function widths(atMs: number): { track: number; fill: number } {
  const rects = ownRects(frameAt(visual, atMs));
  return { track: rects[0]?.width ?? 0, fill: rects[1]?.width ?? 0 };
}

describe('hype-meter', () => {
  it('fills to value by the stressed word, never past it', () => {
    const { track, fill } = widths(SETTLE_AT_MS);
    expect(Math.abs(fill - track * 0.9)).toBeLessThanOrEqual(1);
    for (let t = 0; t <= SETTLE_AT_MS + 400; t += 40) {
      expect(widths(t).fill).toBeLessThanOrEqual(track * 0.9 + 1);
    }
  });

  it('fill uses the neutral→accent gradient, angle 0', () => {
    const fill = ownRects(frameAt(visual, SETTLE_AT_MS))[1];
    expect(fill?.fill).toBe('accent');
    expect(fill?.gradient).toEqual({ from: 'neutral', to: 'accent', angleDeg: 0 });
  });

  it('value 0 draws only the track and label', () => {
    const list = frameAt(visualOf('hype-meter', { label: 'Hype', value: 0 }), SETTLE_AT_MS);
    expect(ownRects(list)).toHaveLength(1);
    expect(ofKind(list, 'path')).toHaveLength(0);
    expect(texts(list)).toEqual(['Hype']);
  });

  it('value 101 is SLOT_INVALID', () => {
    const issues = validateVisual(visualOf('hype-meter', { label: 'Hype', value: 101 }));
    expect(issues[0]).toMatchObject({ code: 'SLOT_INVALID', path: 'data.value' });
  });
});
