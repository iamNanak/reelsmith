import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, texts, visualOf } from '../../../test/support/frames.js';

const visual = visualOf('countdown', { from: 3, label: 'Launch in' });
// Words start at 1000 ms (output) and the visual starts LEAD_MS earlier, at 800. It lasts 2760 ms and
// fades out from 2460, so the count (from the first word) gets (2460 - 200 - 500) / 3 per number.
const START = 1000;
const BEFORE = 900;
const TICK = (2460 - 200 - 500) / 3;

describe('countdown', () => {
  it('shows from, then counts down one number per tick', () => {
    const early = texts(frameAt(visual, BEFORE));
    expect(early).toContain('3');
    const seen = [0, 1, 2]
      .map((k) => START + k * TICK + 100)
      .map((at) => texts(frameAt(visual, at)).find((t) => /^\d$/u.test(t)));
    expect(seen).toEqual(['3', '2', '1']);
  });

  it('shows the end word in accent once the count reaches 0, and no number is accent', () => {
    const done = frameAt(visual, START + 3 * TICK + 150);
    expect(texts(done)).toContain('GO');
    const accent = ofKind(done, 'text').filter((t) => t.color === 'accent');
    expect(accent.map((t) => t.text)).toEqual(['GO']);
    const counting = ofKind(frameAt(visual, START + TICK + 100), 'text');
    expect(counting.some((t) => t.color === 'accent')).toBe(false);
  });

  it('ring trim end equals the share of time left', () => {
    const arc = ofKind(frameAt(visual, START + 1.5 * TICK), 'path').find(
      (p) => p.trim !== undefined,
    );
    expect(arc?.trim?.end).toBeCloseTo(0.5, 1);
  });

  it('every number is sized for the widest of from and end, so the font never changes mid-count', () => {
    const wide = visualOf('countdown', { from: 3, end: 'LIFTOFF' });
    const sizes = [BEFORE, START + TICK + 100, START + 3 * TICK + 150].map((at) => {
      const center = ofKind(frameAt(wide, at), 'text').find((t) => t.text.length > 0);
      return center?.font.sizePx;
    });
    expect(new Set(sizes).size).toBe(1);
  });

  it('from: 0 is SLOT_INVALID', () => {
    const issues = validateVisual(visualOf('countdown', { from: 0 }));
    expect(issues[0]).toMatchObject({ code: 'SLOT_INVALID', path: 'data.from' });
  });
});
