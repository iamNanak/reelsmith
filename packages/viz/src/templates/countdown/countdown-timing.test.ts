import { describe, expect, it } from 'vitest';
import { countdownTiming, END_HOLD_MS } from './countdown-timing.js';

const word = (startMs: number) => ({ i: 0, text: 'go', startMs, endMs: startMs + 200 });

describe('countdownTiming', () => {
  it('counts one number per second when 5 s fit in a 9 s visual', () => {
    const t = countdownTiming({ durationMs: 9000, exitStartMs: 8600, spoken: [word(300)] }, 5);
    expect(t).toEqual({ startMs: 300, tickMs: 1000, compressed: false });
  });

  it('compresses 10 s into a ~3 s visual and still ends before the fade-out', () => {
    const motion = { durationMs: 3000, exitStartMs: 2600, spoken: [word(200)] };
    const t = countdownTiming(motion, 10);
    expect(t.compressed).toBe(true);
    expect(t.startMs + 10 * t.tickMs).toBeLessThanOrEqual(motion.exitStartMs - END_HOLD_MS);
  });

  it('starts at 0 with no spoken words', () => {
    expect(countdownTiming({ durationMs: 9000, exitStartMs: 8600 }, 5).startMs).toBe(0);
  });
});
