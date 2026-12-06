import { RenderReportSchema, type TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionAt, captionEvents } from './caption-frame.js';
import { buildCaptionPages } from './caption-pages.js';
import { buildCaptionUnits } from './caption-units.js';
import { frameCountFor, frameDurationMs, frameStartMs } from './frame-clock.js';

function word(i: number, text: string, timing: [number, number]): TimelineWord {
  const range = { startMs: timing[0], endMs: timing[1] };
  return { i, text, emphasis: false, source: range, output: range };
}

const WORDS = [
  word(0, 'Nobody', [400, 750]),
  word(1, 'tells', [800, 1050]),
  word(2, 'you.', [1080, 1200]),
  word(3, 'Your', [2000, 2250]),
  word(4, 'first', [2270, 2551]),
];
const UNITS = buildCaptionUnits(WORDS);
const PAGES = buildCaptionPages(UNITS);

describe('captionAt', () => {
  it('shows nothing before the first word and during a pause between pages', () => {
    expect(captionAt(PAGES, 0)).toBeUndefined();
    expect(captionAt(PAGES, 1500)).toBeUndefined();
  });

  it('shows the page and highlights the unit being spoken', () => {
    const state = captionAt(PAGES, 900);
    expect(state?.pageIndex).toBe(0);
    expect(state?.unit?.text).toBe('tells');
  });

  it('keeps the highlight on a word through the short gap after it', () => {
    expect(captionAt(PAGES, 770)?.unit?.text).toBe('Nobody');
  });

  it('switches page when the next sentence starts', () => {
    expect(captionAt(PAGES, 2000)?.pageIndex).toBe(1);
    expect(captionAt(PAGES, 2000)?.unit?.text).toBe('Your');
  });
});

describe.each([
  ['29.97 fps', { num: 30000, den: 1001 }],
  ['60 fps', { num: 60, den: 1 }],
])('highlight timing at %s', (_, rate) => {
  it('is never early and at most one frame late for every unit', () => {
    const frames = frameCountFor(rate, 3000);
    for (const unit of UNITS) {
      let first: number | undefined;
      for (let i = 0; i < frames && first === undefined; i++) {
        if (captionAt(PAGES, frameStartMs(rate, i))?.unit === unit) first = frameStartMs(rate, i);
      }
      expect(first).toBeDefined();
      expect(first ?? 0).toBeGreaterThanOrEqual(unit.startMs);
      expect((first ?? 0) - unit.startMs).toBeLessThan(frameDurationMs(rate));
    }
  });
});

describe('captionEvents', () => {
  it('reports when each unit was highlighted, snapped to the frames that show it', () => {
    const events = captionEvents(UNITS, { num: 30, den: 1 });
    expect(events[0]).toEqual({ word: 0, text: 'Nobody', startMs: 400, endMs: 800 });
    // 'first' 2270–2551 ms → shown from frame 69 (2300 ms) until frame 77 (2566.67 ms).
    expect(events.at(-1)).toEqual({ word: 4, text: 'first', startMs: 2300, endMs: 2567 });
  });

  it('fits the RenderReport schema', () => {
    const report = {
      version: 1,
      outputPath: '/tmp/out.mp4',
      durationMs: 3000,
      frameRate: { num: 30, den: 1 },
      frames: 90,
      captionEvents: captionEvents(UNITS, { num: 30, den: 1 }),
      cueEvents: [],
      stageMs: {},
      issues: [],
    };
    expect(RenderReportSchema.safeParse(report).success).toBe(true);
  });
});
