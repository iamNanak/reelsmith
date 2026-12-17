import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const options = [
  { label: 'Rent', percent: 62 },
  { label: 'Buy', percent: 31 },
  { label: 'Depends', percent: 7 },
];
const visual = visualOf('poll', { question: 'Rent or buy?', options, votes: 12480 });

/** The bars: coloured rects that are not the faint tracks (and not the wrapper backdrop). */
function fills(spec: ReturnType<typeof visualOf>, atMs: number) {
  return ofKind(frameAt(spec, atMs), 'rect').filter((r) => r.opacity === undefined && r.radius);
}

function pollOf(percents: number[], extra: Record<string, unknown> = {}) {
  return visualOf('poll', {
    question: 'Pick one',
    options: percents.map((percent, i) => ({
      label: `Option ${String(i)}`,
      percent,
      ...(i === 0 ? extra : {}),
    })),
  });
}

describe('poll', () => {
  it('fills each option to its share by the stressed word', () => {
    const widths = fills(visual, SETTLE_AT_MS).map((r) => r.width);
    expect(widths).toHaveLength(3);
    expect((widths[0] ?? 0) / (widths[1] ?? 1)).toBeCloseTo(62 / 31, 5);
    expect((widths[0] ?? 0) / (widths[2] ?? 1)).toBeCloseTo(62 / 7, 5);
    const growing = fills(visual, 1200).map((r) => r.width);
    expect(growing[0] ?? 0).toBeLessThan(widths[0] ?? 0);
  });

  it('colours the winner accent only after values land', () => {
    expect(fills(visual, 1200).some((r) => r.fill === 'accent')).toBe(false);
    const settled = fills(visual, SETTLE_AT_MS + 1);
    expect(settled.map((r) => r.fill)).toEqual(['accent', 'neutral', 'neutral']);
  });

  it('has no winner when the top shares tie and none is highlighted', () => {
    const tie = pollOf([50, 50]);
    expect(fills(tie, SETTLE_AT_MS + 1).some((r) => r.fill === 'accent')).toBe(false);
  });

  it('a highlighted option wins over the largest', () => {
    const spec = visualOf('poll', {
      question: 'Pick one',
      options: [
        { label: 'A', percent: 70 },
        { label: 'B', percent: 30, highlight: true },
      ],
    });
    expect(fills(spec, SETTLE_AT_MS + 1).map((r) => r.fill)).toEqual(['neutral', 'accent']);
  });

  it('warns when percents add to 90 and scales bars to 100', () => {
    const ninety = pollOf([50, 30, 10]);
    expect(validateVisual(ninety)).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'POLL_TOTAL_NOT_100',
        path: 'data.options',
        message: 'The options add up to 90%; the bars are scaled so they add up to 100%',
      }),
    ]);
    const widths = fills(ninety, SETTLE_AT_MS).map((r) => r.width);
    const track = ofKind(frameAt(ninety, SETTLE_AT_MS), 'rect').find((r) => r.opacity === 0.25);
    expect((widths[0] ?? 0) / (track?.width ?? 1)).toBeCloseTo(50 / 90, 5);
  });

  it('does not warn at 99 or 101', () => {
    expect(validateVisual(pollOf([60, 39]))).toEqual([]);
    expect(validateVisual(pollOf([60, 41]))).toEqual([]);
  });

  it('counts votes up and reads "12K votes" at settle', () => {
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toContain('12K votes');
    const early = texts(frameAt(visual, 1200)).find((t) => t.endsWith(' votes'));
    expect(early).not.toBe('12K votes');
  });

  it('rejects all-zero shares and more than 4 options', () => {
    expect(validateVisual(pollOf([0, 0]))[0]).toMatchObject({
      code: 'SLOT_INVALID',
      path: 'data.options',
      message: 'at least one option needs a share above 0',
    });
    expect(validateVisual(pollOf([20, 20, 20, 20, 20]))[0]).toMatchObject({
      code: 'SLOT_INVALID',
      message: 'at most 4 options stay readable on a phone',
    });
  });
});
