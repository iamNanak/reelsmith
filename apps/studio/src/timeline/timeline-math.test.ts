import { describe, expect, it } from 'vitest';
import { dragRange, rangeToAnchor, snapMs, wordAt, wordEdges } from './drag.js';
import {
  clampPxPerMs,
  fitPxPerMs,
  formatTimecode,
  msToPx,
  pxToMs,
  rubberBand,
  tickStepMs,
  zoomAnchorPx,
  zoomAround,
} from './scale.js';

const words = [
  { range: { startMs: 400, endMs: 750 } },
  { range: { startMs: 800, endMs: 1050 } },
  { range: { startMs: 1080, endMs: 1200 } },
];

describe('time ↔ px', () => {
  it('round-trips', () => {
    expect(msToPx(1500, 0.2)).toBe(300);
    expect(pxToMs(300, 0.2)).toBe(1500);
  });

  it('clamps zoom and fits a clip to the width', () => {
    expect(clampPxPerMs(10)).toBe(1.2);
    expect(clampPxPerMs(0)).toBe(0.024);
    expect(fitPxPerMs(10_000, 1000)).toBe(0.1);
  });

  it('zooms around the pointer, keeping the time under it still', () => {
    const before = { pxPerMs: 0.1, scrollLeft: 200 };
    const after = zoomAround(before, { factor: 2, anchorPx: 100 });
    expect(after.pxPerMs).toBe(0.2);
    expect(pxToMs(after.scrollLeft + 100, after.pxPerMs)).toBeCloseTo(3000);
  });

  it('rubber-bands past the end: smaller, never past the dimension', () => {
    expect(rubberBand(0, 100)).toBe(0);
    expect(rubberBand(50, 100)).toBeLessThan(50);
    expect(rubberBand(10_000, 100)).toBeLessThan(100);
    expect(rubberBand(-50, 100)).toBeCloseTo(-rubberBand(50, 100));
  });

  it('picks readable tick steps and formats timecodes', () => {
    expect(tickStepMs(0.1)).toBe(1000);
    expect(tickStepMs(1)).toBe(100);
    expect(formatTimecode(65_432)).toBe('1:05.43');
  });
});

describe('snapping', () => {
  it('collects unique sorted word edges', () => {
    expect(wordEdges(words)).toEqual([400, 750, 800, 1050, 1080, 1200]);
  });

  it('snaps to the nearest edge within the threshold only', () => {
    const edges = wordEdges(words);
    expect(snapMs(790, edges, 30)).toBe(800);
    expect(snapMs(770, edges, 30)).toBe(750);
    expect(snapMs(900, edges, 30)).toBe(900);
    expect(snapMs(5000, edges, 30)).toBe(5000);
  });
});

describe('range drag', () => {
  const base = {
    range: { startMs: 800, endMs: 1050 },
    durationMs: 2000,
    edges: wordEdges(words),
    snapThresholdMs: 30,
  };

  it('moves the start edge and snaps it to a word edge', () => {
    expect(dragRange({ ...base, handle: 'start', deltaMs: -60 })).toEqual({
      startMs: 750,
      endMs: 1050,
    });
  });

  it('keeps the minimum length and the clip bounds', () => {
    expect(dragRange({ ...base, handle: 'end', deltaMs: -1000 }).endMs).toBe(840);
    expect(dragRange({ ...base, handle: 'end', deltaMs: 5000 }).endMs).toBe(2000);
    expect(dragRange({ ...base, handle: 'start', deltaMs: -5000 }).startMs).toBe(0);
  });

  it('moves the whole range keeping its length and snapping either end', () => {
    const moved = dragRange({ ...base, handle: 'move', deltaMs: 270 });
    expect(moved).toEqual({ startMs: 1080, endMs: 1330 });
    const clamped = dragRange({ ...base, handle: 'move', deltaMs: 5000 });
    expect(clamped).toEqual({ startMs: 1750, endMs: 2000 });
  });

  it('turns a range into the words it covers, and finds the word at a time', () => {
    expect(rangeToAnchor({ startMs: 700, endMs: 1100 }, words)).toEqual({
      startWord: 1,
      endWord: 1,
    });
    expect(rangeToAnchor({ startMs: 0, endMs: 100 }, words)).toBeUndefined();
    expect(wordAt(1075, words)).toBe(2);
    expect(wordAt(0, words)).toBe(0);
  });
});

describe('zoomAnchorPx', () => {
  const view = { pxPerMs: 0.1, scrollLeft: 500, widthPx: 800 };

  it('anchors on the playhead when it is on screen', () => {
    // 8 s × 0.1 px/ms = 800 px of canvas, 300 px into the 500 px-scrolled viewport.
    expect(zoomAnchorPx({ ...view, playheadMs: 8000 })).toBe(300);
    expect(zoomAnchorPx({ ...view, playheadMs: 5000 })).toBe(0);
    expect(zoomAnchorPx({ ...view, playheadMs: 13_000 })).toBe(800);
  });

  it('keeps the view centre when the playhead is off screen', () => {
    expect(zoomAnchorPx({ ...view, playheadMs: 1000 })).toBe(400);
    expect(zoomAnchorPx({ ...view, playheadMs: 20_000 })).toBe(400);
  });

  it('zooming around the playhead keeps it at the same place on screen', () => {
    const anchorPx = zoomAnchorPx({ ...view, playheadMs: 8000 });
    const next = zoomAround(view, { factor: 1.5, anchorPx });
    expect(msToPx(8000, next.pxPerMs) - next.scrollLeft).toBeCloseTo(300);
  });
});
