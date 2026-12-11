import type { Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { CaptionPage } from '../domain/caption-pages.js';
import { defaultTheme } from '../domain/visual-themes.js';
import { firstScrimFrames, videoVisualStarts, type ScrimClock } from './frame-warm.js';
import type { ScheduledVisual } from './visual-setup.js';

const rate = { num: 30, den: 1 };

const page = (startMs: number, endMs: number): CaptionPage => ({ lines: [], startMs, endMs });

/** Page A 0–1000 ms, page B 1033.3–2000 ms (it starts on frame 31); no scrim before 200 ms. */
const clock: ScrimClock = {
  pages: [page(0, 1000), page(1033.3, 2000)],
  rate,
  scrimAt: (atMs) => atMs >= 200,
};

function visual(template: string, startMs: number, endMs: number): ScheduledVisual {
  const item: Visual = {
    id: `${template}-${String(startMs)}`,
    template,
    anchor: { startWord: 0, endWord: 0 },
    layout: 'full-screen',
    data: {},
    theme: 'style-default',
  };
  return { visual: item, theme: defaultTheme(), window: { startMs, endMs }, words: [] };
}

describe('firstScrimFrames', () => {
  it('page starting on an odd frame is warmed at stride 2', () => {
    expect(firstScrimFrames(clock, { first: 30, last: 58 })).toEqual([31]);
  });

  it('a page that began before the window is warmed at its first scrim frame', () => {
    expect(firstScrimFrames(clock, { first: 20, last: 28 })).toEqual([6]); // 200 ms → frame 6
  });

  it('a page whose scrim never shows up to the window end is not warmed', () => {
    const hidden: ScrimClock = { ...clock, scrimAt: (atMs) => atMs >= 1500 };
    expect(firstScrimFrames(hidden, { first: 20, last: 28 })).toEqual([]);
  });

  it('a page starting a hair above a grid point is warmed on the next frame', () => {
    const hair: ScrimClock = { ...clock, pages: [page(1000 + 1e-9, 2000)] };
    expect(firstScrimFrames(hair, { first: 40, last: 50 })).toEqual([31]);
  });
});

describe('videoVisualStarts', () => {
  it('video visuals that began before the window warm at their first frame', () => {
    expect(
      videoVisualStarts([visual('video', 500, 3000), visual('counter', 0, 3000)], {
        first: 60,
        last: 80,
        rate,
      }),
    ).toEqual([15]);
  });

  it('a video visual that ended before the window is not warmed', () => {
    expect(videoVisualStarts([visual('video', 0, 1000)], { first: 60, last: 80, rate })).toEqual(
      [],
    );
  });
});
