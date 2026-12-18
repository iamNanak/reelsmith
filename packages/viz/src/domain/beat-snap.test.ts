import { describe, expect, it } from 'vitest';
import { WINDOW, WORDS } from '../../test/support/frames.js';
import { snapToBeats } from './beat-snap.js';
import { LEAD_MS, motionAt, visualActiveRange } from './motion.js';
import { activeSteps, stepStartMs } from './steps.js';

describe('snapToBeats', () => {
  it('moves a moment onto a beat up to 120 ms later or earlier, never further', () => {
    expect(snapToBeats(1000, [1090])).toBe(1090);
    expect(snapToBeats(1000, [1130])).toBe(1000);
    expect(snapToBeats(1000, [890])).toBe(890);
    expect(snapToBeats(1000, [880])).toBe(880);
    expect(snapToBeats(1000, [879])).toBe(1000);
  });

  it('takes the nearest beat', () => {
    expect(snapToBeats(1000, [900, 1050, 1100])).toBe(1050);
  });

  it('falls back to the half-beat between two beats when no whole beat is in reach', () => {
    expect(snapToBeats(1240, [0, 500, 1000, 1500])).toBe(1250);
    // A whole beat in reach wins over a nearer half-beat.
    expect(snapToBeats(1110, [0, 500, 1000, 1500, 2000])).toBe(1000);
  });

  it('has no half-beat across a loop seam, where the gap is not the beat', () => {
    expect(snapToBeats(1560, [0, 500, 1000, 1300, 1800])).toBe(1550);
    expect(snapToBeats(1150, [0, 500, 1000, 1300, 1800])).toBe(1150);
  });

  it('leaves the moment alone without beats', () => {
    expect(snapToBeats(1000, undefined)).toBe(1000);
    expect(snapToBeats(1000, [])).toBe(1000);
  });
});

describe('an action on the beat', () => {
  const spoken = [{ i: 2, text: 'w2', startMs: 1000, endMs: 1260 }];
  const step = { atWord: 2, do: 'focus' as const, target: 'left' };

  it('starts on a beat within 120 ms of its word, else on its word', () => {
    expect(stepStartMs(step, spoken, [1090])).toBe(1090);
    expect(stepStartMs(step, spoken, [1130])).toBe(1000);
    expect(stepStartMs(step, spoken, [890])).toBe(890);
    expect(stepStartMs(step, spoken)).toBe(1000);
  });

  it('fires on the beat in a real frame (output beats become local ones)', () => {
    // Word 2 is spoken at output 1600; the visual starts at 1000 − lead.
    const startMs = WINDOW.startMs - LEAD_MS;
    const beatsMs = [1690];
    const at = (ms: number) => motionAt({ window: WINDOW, words: WORDS, beatsMs }, ms);
    const before = at(1650);
    const after = at(1700);
    if (before === undefined || after === undefined) throw new Error('off screen');
    expect(before.beatsMs).toEqual([1690 - startMs]);
    expect(activeSteps([step], before)).toEqual([]);
    expect(activeSteps([step], after).map((a) => a.step)).toEqual([step]);
  });
});

describe('the entrance on the beat', () => {
  it('snaps the window start the same way, then enters its lead before it', () => {
    const range = (beatsMs?: number[]) =>
      visualActiveRange({ window: WINDOW, ...(beatsMs === undefined ? {} : { beatsMs }) });
    expect(range().startMs).toBe(1000 - LEAD_MS);
    expect(range([1090]).startMs).toBe(1090 - LEAD_MS);
    expect(range([1130]).startMs).toBe(1000 - LEAD_MS);
    expect(range([890]).startMs).toBe(890 - LEAD_MS);
  });

  it('keeps a split on its word: render cuts the footage there', () => {
    const split = { window: WINDOW, hardCut: true, beatsMs: [1090] };
    expect(visualActiveRange(split).startMs).toBe(1000);
  });
});
