import { describe, expect, it } from 'vitest';
import {
  baselineRange,
  cueBaselineY,
  HEAD_ROOM_SHARE,
  headTopOf,
  median,
  readPlacement,
  type CueWindow,
} from './cue-placement.js';

describe('readPlacement', () => {
  it('is undefined without a placement field', () => {
    expect(readPlacement('featured', { binder: 'anchored-text' })).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it('reads { to: "head", overlapPx }', () => {
    const note = { placement: { to: 'head', overlapPx: 60 } };
    expect(readPlacement('featured', note)).toEqual({
      ok: true,
      value: { to: 'head', overlapPx: 60 },
    });
  });

  it.each([
    ['an unknown target', { to: 'face', overlapPx: 60 }],
    ['a negative overlap', { to: 'head', overlapPx: -1 }],
    ['a missing overlap', { to: 'head' }],
    ['a non-object', 'head'],
  ])('rejects %s with SLOT_SCHEMA_INVALID', (_name, placement) => {
    const result = readPlacement('featured', { placement });
    expect(result.ok ? undefined : result.error.code).toBe('SLOT_SCHEMA_INVALID');
    expect(result.ok ? undefined : result.error.message).toContain('placement');
  });
});

describe('headTopOf', () => {
  it('is the face box top minus the head-room share of its height', () => {
    expect(headTopOf({ y: 0.3, h: 0.2 })).toBeCloseTo(0.3 - HEAD_ROOM_SHARE * 0.2);
  });
});

describe('median', () => {
  it('is undefined for no values', () => {
    expect(median([])).toBeUndefined();
  });

  it('is the middle value, or the mean of the two middle values', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('ignores a single stray value', () => {
    expect(median([0.3, 0.31, 0.29, 0.9, 0.3])).toBe(0.3);
  });
});

describe('baselineRange', () => {
  const safeBox = { x: 130, y: 0, width: 820, height: 1536 };

  it('keeps the word top below the top margin and the baseline above the captions', () => {
    const range = baselineRange({
      safeBox,
      frameHeight: 1920,
      ascentPx: 210,
      captionTopPx: 1280,
      gapPx: 24,
    });
    // Top margin 4% of 1920 = 77 (rounded up); the word reaches 210 above its baseline.
    expect(range).toEqual({ min: 77 + 210, max: 1280 - 24 });
  });

  it('uses the safe box bottom when there are no captions', () => {
    const range = baselineRange({ safeBox, frameHeight: 1920, ascentPx: 210, gapPx: 24 });
    expect(range.max).toBe(1536 - 24);
  });
});

describe('cueBaselineY', () => {
  const range = { min: 287, max: 1256 };
  const sourceToRow = (y: number) => y * 1920;
  const box = (y: number) => ({ x: 0.4, y, w: 0.2, h: 0.2 });

  function window(samples: CueWindow['samples']): CueWindow {
    return { samples, fromMs: 1000, toMs: 2000, toOutputMs: (ms) => ms };
  }

  it('puts the baseline overlapPx below the median head top over the cue', () => {
    const samples = [
      { atMs: 500, box: box(0.1) },
      { atMs: 1000, box: box(0.3) },
      { atMs: 1500, box: box(0.32) },
      { atMs: 1900, box: box(0.31) },
      { atMs: 2500, box: box(0.6) },
    ];
    const head = (0.31 - HEAD_ROOM_SHARE * 0.2) * 1920;
    expect(cueBaselineY(window(samples), { overlapPx: 60, range, sourceToRow })).toBeCloseTo(
      head + 60,
    );
  });

  it('is undefined when no face was seen while the cue shows', () => {
    const samples = [{ atMs: 500, box: box(0.3) }, { atMs: 1500 }];
    expect(cueBaselineY(window(samples), { overlapPx: 60, range, sourceToRow })).toBeUndefined();
  });

  it('skips samples inside a cut (no output time)', () => {
    const samples = [
      { atMs: 1200, box: box(0.3) },
      { atMs: 1300, box: box(0.6) },
    ];
    const cut: CueWindow = { ...window(samples), toOutputMs: (ms) => (ms > 1250 ? undefined : ms) };
    const head = (0.3 - HEAD_ROOM_SHARE * 0.2) * 1920;
    expect(cueBaselineY(cut, { overlapPx: 0, range, sourceToRow })).toBeCloseTo(head);
  });

  it('clamps to the safe top and to the caption block', () => {
    const high = [{ atMs: 1500, box: box(0) }];
    const low = [{ atMs: 1500, box: box(0.8) }];
    expect(cueBaselineY(window(high), { overlapPx: 60, range, sourceToRow })).toBe(287);
    expect(cueBaselineY(window(low), { overlapPx: 60, range, sourceToRow })).toBe(1256);
  });

  it('is undefined when the range is empty (no room anywhere)', () => {
    const samples = [{ atMs: 1500, box: box(0.3) }];
    const none = { min: 900, max: 800 };
    expect(
      cueBaselineY(window(samples), { overlapPx: 60, range: none, sourceToRow }),
    ).toBeUndefined();
  });
});
