import type { TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  ENTRY_MS,
  EXIT_MS,
  HOLD_MS,
  LEAD_MS,
  motionAt,
  stressedWord,
  visualActiveRange,
} from './motion.js';

function word(i: number, text: string, emphasis = false): TimelineWord {
  const startMs = 1000 + i * 300;
  const range = { startMs, endMs: startMs + 250 };
  return { i, text, emphasis, source: range, output: range };
}

const words = [
  word(0, 'revenue'),
  word(1, 'grew'),
  word(2, '3x'),
  word(3, 'this'),
  word(4, 'year'),
];
const window = { startMs: 1000, endMs: 2450 };

describe('visualActiveRange', () => {
  it('starts just before the first word and holds after the last', () => {
    expect(visualActiveRange({ window })).toEqual({
      startMs: 1000 - LEAD_MS,
      endMs: 2450 + HOLD_MS,
    });
  });

  it('is gone before the next visual starts', () => {
    expect(visualActiveRange({ window, exitByMs: 2600 }).endMs).toBe(2600);
  });
});

describe('stressedWord', () => {
  it('prefers the emphasised word, then a word with a digit, then the last word', () => {
    expect(stressedWord([word(0, 'big'), word(1, 'win', true)])?.text).toBe('win');
    expect(stressedWord(words)?.text).toBe('3x');
    expect(stressedWord([word(0, 'so'), word(1, 'good')])?.text).toBe('good');
  });
});

describe('motionAt', () => {
  const timing = { window, words };

  it('is undefined outside the active range', () => {
    expect(motionAt(timing, 700)).toBeUndefined();
    expect(motionAt(timing, 2450 + HOLD_MS)).toBeUndefined();
  });

  it('enters with ease-out over ENTRY_MS, ahead of a linear ramp', () => {
    const start = 1000 - LEAD_MS;
    const quarter = motionAt(timing, start + ENTRY_MS / 4);
    expect(quarter?.entry).toBeGreaterThan(0.25);
    expect(motionAt(timing, start + ENTRY_MS)?.opacity).toBe(1);
    expect(ENTRY_MS).toBeGreaterThanOrEqual(300);
    expect(ENTRY_MS).toBeLessThanOrEqual(500);
  });

  it('settles values on the end of the stressed word', () => {
    const settleAt = words[2]?.output.endMs ?? 0;
    expect(motionAt(timing, settleAt - 100)?.value).toBeLessThan(1);
    expect(motionAt(timing, settleAt)?.value).toBe(1);
  });

  it('only ever rises: value and entry never go back or past 1 (no bounce)', () => {
    let lastValue = 0;
    for (let t = 800; t < 2450 + HOLD_MS; t += 10) {
      const m = motionAt(timing, t);
      expect(m?.value).toBeGreaterThanOrEqual(lastValue);
      expect(m?.value).toBeLessThanOrEqual(1);
      lastValue = m?.value ?? 0;
    }
  });

  it('fades out over the last EXIT_MS', () => {
    const end = 2450 + HOLD_MS;
    expect(motionAt(timing, end - EXIT_MS - 1)?.opacity).toBe(1);
    expect(motionAt(timing, end - 1)?.opacity).toBeLessThan(0.05);
  });
});
