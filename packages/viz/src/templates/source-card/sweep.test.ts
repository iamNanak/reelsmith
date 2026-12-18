import { describe, expect, it } from 'vitest';
import type { Motion, SpokenWord } from '../../domain/motion.js';
import { motionTiming } from '../../domain/motion-timing.js';
import { lineShown, PAN_MS, quoteSweeps, SWEEP_GAP_MS, sweepMs, sweepStartMs } from './sweep.js';

const SETTLE = 1500;

function heard(text: string, fromMs: number): SpokenWord[] {
  return text.split(' ').map((word, i) => ({
    i,
    text: word,
    startMs: fromMs + i * 300,
    endMs: fromMs + i * 300 + 260,
  }));
}

function motionOf(spoken: readonly SpokenWord[] = [], localMs = 0): Motion {
  return {
    localMs,
    durationMs: 5000,
    settleMs: SETTLE,
    exitStartMs: 4700,
    entry: 1,
    opacity: 1,
    value: 1,
    timing: motionTiming('overlay-graphic'),
    spoken,
  };
}

const box = { x: 0.1, y: 0.2, width: 0.6, height: 0.02 };

describe('source-card sweep', () => {
  it('atWord wins over matching', () => {
    const motion = motionOf(heard('the rent went up forty percent this year', 200));
    const quote = { text: 'rent went up forty percent', atWord: 6 };
    expect(sweepStartMs(quote, motion)).toBe(200 + 6 * 300);
  });

  it('matches spoken words when no atWord', () => {
    const motion = motionOf(heard('so the rent went up forty percent', 200));
    const quote = { text: 'Rent went up forty percent.' };
    expect(sweepStartMs(quote, motion)).toBe(200 + 2 * 300);
    // rent (2) … percent (6): 4 × 300 + 260 ms, inside [400, 1200] for one line.
    expect(sweepMs(quote, motion)).toBe(1200);
    expect(sweepMs({ ...quote, boxes: [box, box] }, motion)).toBe(4 * 300 + 260);
  });

  it('falls back to settle', () => {
    const motion = motionOf(heard('nothing here matches at all', 0));
    const quote = { text: 'Rent went up forty percent', boxes: [box, box] };
    expect(sweepStartMs(quote, motion)).toBe(SETTLE);
    expect(sweepMs(quote, motion)).toBe(1200);
  });

  it('second unmatched quote follows the first by 400 ms', () => {
    const quotes = [{ text: 'alpha beta' }, { text: 'gamma delta' }];
    const [first, second] = quoteSweeps(quotes, motionOf());
    expect(first?.startMs).toBe(SETTLE);
    expect(second?.startMs).toBe(SETTLE + 600 + SWEEP_GAP_MS);
  });

  it('a quote read before the one above it waits until that one ends', () => {
    const motion = motionOf(heard('w0 w1 w2 w3 w4 w5 w6 w7', 0));
    const quotes = [
      { text: 'alpha beta', atWord: 5 },
      { text: 'gamma delta', atWord: 1 },
    ];
    const [first, second] = quoteSweeps(quotes, motion);
    expect(first?.startMs).toBe(1500);
    expect(second?.startMs).toBe(1500 + 600);
  });

  it('atWord on a cut word starts at the next spoken word', () => {
    const spoken = heard('the rent went up forty percent this year', 200).filter((w) => w.i !== 6);
    const quote = { text: 'nothing matches here at all', atWord: 6 };
    expect(sweepStartMs(quote, motionOf(spoken))).toBe(200 + 7 * 300);
  });

  it('a quick second quote waits for the camera pan to finish', () => {
    const spoken: SpokenWord[] = ['w0', 'w1', 'w2', 'w3'].map((text, i) => ({
      i,
      text,
      startMs: i * 150,
      endMs: i * 150 + 150,
    }));
    const quotes = [{ text: 'w0 w1' }, { text: 'w2 w3' }];
    const [first, second] = quoteSweeps(quotes, motionOf(spoken));
    expect(first?.ms).toBe(400);
    expect((second?.startMs ?? 0) - (first?.startMs ?? 0)).toBeGreaterThanOrEqual(PAN_MS);
  });

  it('lineShown fills line 1 before line 2', () => {
    const wide = { ...box, width: 0.75 };
    const narrow = { ...box, width: 0.25 };
    const [sweep] = quoteSweeps([{ text: 'alpha beta', boxes: [wide, narrow] }], motionOf());
    if (sweep === undefined) throw new Error('no sweep');
    const at = (share: number) => sweep.startMs + share * sweep.ms;
    expect(lineShown(sweep, sweep.startMs - 1, 0)).toBe(0);
    expect(lineShown(sweep, at(0.375), 0)).toBeCloseTo(0.5, 6);
    expect(lineShown(sweep, at(0.375), 1)).toBe(0);
    expect(lineShown(sweep, at(0.875), 0)).toBe(1);
    expect(lineShown(sweep, at(0.875), 1)).toBeCloseTo(0.5, 6);
    expect(lineShown(sweep, at(1.5), 1)).toBe(1);
  });
});
