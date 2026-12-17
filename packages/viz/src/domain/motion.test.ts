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

  it('lists the words heard in local ms, skipping words joined to another', () => {
    const joined = [...words.slice(0, 4), { ...word(4, 'year'), joinedTo: 3 }];
    const motion = motionAt({ window, words: joined }, 1500);
    expect(motion?.spoken).toEqual([
      { i: 0, text: 'revenue', startMs: LEAD_MS, endMs: LEAD_MS + 250 },
      { i: 1, text: 'grew', startMs: LEAD_MS + 300, endMs: LEAD_MS + 550 },
      { i: 2, text: '3x', startMs: LEAD_MS + 600, endMs: LEAD_MS + 850 },
      { i: 3, text: 'this', startMs: LEAD_MS + 900, endMs: LEAD_MS + 1150 },
    ]);
    expect(motionAt({ window }, 1500)?.spoken).toBeUndefined();
  });
});

describe('hard-cut motion (split)', () => {
  it('is on screen exactly over its words, fully in place, with no lead or hold', () => {
    expect(visualActiveRange({ window, hardCut: true })).toEqual(window);
    expect(motionAt({ window, hardCut: true }, window.startMs - 1)).toBeUndefined();
    expect(motionAt({ window, hardCut: true }, window.endMs)).toBeUndefined();
    const first = motionAt({ window, words, hardCut: true }, window.startMs);
    expect(first).toMatchObject({ entry: 1, opacity: 1, value: 0 });
    const last = motionAt({ window, words, hardCut: true }, window.endMs - 1);
    expect(last).toMatchObject({ entry: 1, opacity: 1 });
    expect(last?.spoken?.[1]).toEqual({ i: 1, text: 'grew', startMs: 300, endMs: 550 });
  });

  it('settles its values by the end and stops at the next visual', () => {
    const short = { startMs: 1000, endMs: 1300 };
    const motion = motionAt({ window: short, hardCut: true }, 1299);
    expect(motion?.settleMs).toBe(300);
    expect(visualActiveRange({ window, exitByMs: 1500, hardCut: true }).endMs).toBe(1500);
  });
});
