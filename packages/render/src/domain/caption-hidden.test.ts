import type { TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionEvents } from './caption-frame.js';
import { captionHiddenAt, shownCaptionEvents } from './caption-hidden.js';
import { buildCaptionUnits } from './caption-units.js';

function word(i: number, text: string, timing: [number, number]): TimelineWord {
  const range = { startMs: timing[0], endMs: timing[1] };
  return { i, text, emphasis: false, source: range, output: range };
}

const RATE = { num: 30, den: 1 };
// 'Nobody' is shown 400–800 ms and 'tells' 800–1067 ms at 30 fps.
const UNITS = buildCaptionUnits([word(0, 'Nobody', [400, 750]), word(1, 'tells', [800, 1050])]);

describe('captionHiddenAt', () => {
  it('hides from the range start up to, not including, its end', () => {
    const hidden = [{ startMs: 300, endMs: 600 }];
    expect([299, 300, 599, 600].map((ms) => captionHiddenAt(hidden, ms))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('hides nothing with no ranges', () => {
    expect(captionHiddenAt([], 0)).toBe(false);
  });
});

describe('shownCaptionEvents', () => {
  it('is captionEvents unchanged with no hidden ranges', () => {
    expect(shownCaptionEvents(UNITS, RATE, [])).toEqual(captionEvents(UNITS, RATE));
  });

  it('splits an event a range sits inside', () => {
    const events = shownCaptionEvents(UNITS, RATE, [{ startMs: 500, endMs: 600 }]);
    expect(events.filter((e) => e.word === 0)).toEqual([
      { word: 0, text: 'Nobody', startMs: 400, endMs: 500 },
      { word: 0, text: 'Nobody', startMs: 600, endMs: 800 },
    ]);
  });

  it('drops an event the range covers and trims the one it overlaps', () => {
    const events = shownCaptionEvents(UNITS, RATE, [{ startMs: 0, endMs: 900 }]);
    expect(events).toEqual([{ word: 1, text: 'tells', startMs: 900, endMs: 1067 }]);
  });

  it('snaps the range to the frames the pass hides', () => {
    // 510–590 ms hides the frames starting at 533 ms and 567 ms; 600 ms draws again.
    const events = shownCaptionEvents(UNITS, RATE, [{ startMs: 510, endMs: 590 }]);
    expect(events.filter((e) => e.word === 0).map((e) => [e.startMs, e.endMs])).toEqual([
      [400, 533],
      [600, 800],
    ]);
  });
});
