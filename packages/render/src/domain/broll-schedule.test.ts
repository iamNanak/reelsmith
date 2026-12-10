import { describe, expect, it } from 'vitest';
import type { BrollItem, Timeline } from '@reelsmith/schema';
import { BROLL_STYLE_DEFAULTS } from './broll-style.js';
import type { BrollStyle } from './broll-style.js';
import { fitDurations, scheduleBroll, transitionFor } from './broll-schedule.js';

const baseFade = BROLL_STYLE_DEFAULTS.transitions.fade;
if (baseFade === undefined) throw new Error('defaults changed');
const style: BrollStyle = {
  ...BROLL_STYLE_DEFAULTS,
  transitions: {
    ...BROLL_STYLE_DEFAULTS.transitions,
    fade: { ...baseFade, durationMs: 320, minMs: 160 },
  },
};

function timelineOf(words: [number, number][], durationMs: number): Timeline {
  return {
    durationMs,
    segments: [{ sourceStartMs: 0, sourceEndMs: durationMs, outputStartMs: 0 }],
    words: words.map(([s, e], i) => ({
      i,
      text: 'w',
      emphasis: false,
      source: { startMs: s, endMs: e },
      output: { startMs: s, endMs: e },
    })),
  };
}

const item = (id: string, layout: BrollItem['layout'], [a, b]: [number, number]): BrollItem => ({
  id,
  path: '/x.png',
  anchor: { startWord: a, endWord: b },
  layout,
});

const words: [number, number][] = [
  [0, 1000],
  [1000, 2000],
  [2000, 3000],
  [3000, 4000],
  [4000, 5000],
];
const timeline = timelineOf(words, 5000);
const run = (items: BrollItem[], hookEndMs?: number, tl = timeline) =>
  scheduleBroll({ items, timeline: tl, hookEndMs, style });

describe('fitDurations', () => {
  const t = { durationMs: 320, minMs: 160 };
  it('keeps, scales and floors', () => {
    expect(fitDurations(1000, t, true)).toEqual({ entryMs: 320, exitMs: 320 });
    expect(fitDurations(500, t, true)).toEqual({ entryMs: 250, exitMs: 250 });
    expect(fitDurations(300, t, true)).toEqual({ entryMs: 160, exitMs: 160 });
    expect(fitDurations(300, t, false)).toEqual({ entryMs: 300, exitMs: 0 });
  });
});

describe('transitionFor', () => {
  it('uses the named one, else the default, known false when unknown', () => {
    expect(
      transitionFor({ ...item('a', 'full', [0, 1]), transition: 'none' }, style),
    ).toMatchObject({
      id: 'none',
      known: true,
    });
    expect(transitionFor(item('a', 'full', [0, 1]), style)).toMatchObject({
      id: 'fade',
      known: true,
    });
    expect(transitionFor({ ...item('a', 'full', [0, 1]), transition: 'zzz' }, style)).toMatchObject(
      {
        id: 'fade',
        known: false,
      },
    );
  });
});

describe('scheduleBroll', () => {
  it('covering layout in the hook starts at hookEndMs, delayedByHook', () => {
    const { scheduled } = run([item('a', 'full', [0, 2])], 1500);
    expect(scheduled[0]).toMatchObject({ startMs: 1500, endMs: 3000, delayedByHook: true });
  });

  it('drops a covering layout with too little left after the hook', () => {
    const r = run([item('a', 'full', [0, 0])], 700);
    expect(r.scheduled).toEqual([]);
    expect(r.dropped).toEqual(['a']);
    expect(run([item('b', 'full', [0, 0])], 1000).dropped).toEqual(['b']);
  });

  it('card and overlay keep their window during the hook', () => {
    const { scheduled } = run([item('a', 'card', [0, 1]), item('b', 'overlay', [2, 3])], 1500);
    expect(scheduled[0]).toMatchObject({ startMs: 0, delayedByHook: false });
    expect(scheduled[1]).toMatchObject({ startMs: 2000, delayedByHook: false });
  });

  it('back-to-back (gap <= 250 ms): first holds until the next starts, no exit', () => {
    const tl = timelineOf(
      [
        [0, 1000],
        [1100, 2100],
        [2300, 3300],
      ],
      3300,
    );
    const { scheduled } = run(
      [item('a', 'full', [0, 0]), item('b', 'full', [1, 1]), item('c', 'full', [2, 2])],
      undefined,
      tl,
    );
    expect(scheduled[0]).toMatchObject({ endMs: 1100, exitMs: 0 });
    expect(scheduled[1]).toMatchObject({ endMs: 2300, exitMs: 0 });
    expect(scheduled[2]?.exitMs).toBe(320);
  });

  it('a gap over 250 ms keeps both exits', () => {
    const tl = timelineOf(
      [
        [0, 1000],
        [1400, 2400],
      ],
      2400,
    );
    const { scheduled } = run(
      [item('a', 'full', [0, 0]), item('b', 'full', [1, 1])],
      undefined,
      tl,
    );
    expect(scheduled[0]).toMatchObject({ endMs: 1000, exitMs: 320 });
  });

  it('boundary: a 250 ms gap is back-to-back, 251 ms is not', () => {
    const pair = (gap: number) => {
      const tl = timelineOf(
        [
          [0, 1000],
          [1000 + gap, 2000 + gap],
        ],
        2000 + gap,
      );
      return run([item('a', 'full', [0, 0]), item('b', 'full', [1, 1])], undefined, tl).scheduled;
    };
    expect(pair(250)[0]).toMatchObject({ endMs: 1250, exitMs: 0 });
    expect(pair(251)[0]).toMatchObject({ endMs: 1000, exitMs: 320 });
  });

  it('boundary: a hook leaving exactly 600 ms keeps the B-roll; 599 ms drops it', () => {
    const kept = run([item('a', 'full', [0, 0])], 400);
    expect(kept.dropped).toEqual([]);
    expect(kept.scheduled[0]).toMatchObject({ startMs: 400, endMs: 1000, delayedByHook: true });
    expect(run([item('b', 'full', [0, 0])], 401).dropped).toEqual(['b']);
  });

  it('a window across a cut is one continuous range', () => {
    const tl = timelineOf(
      [
        [0, 1000],
        [1000, 2000],
        [2000, 3000],
      ],
      3000,
    );
    const { scheduled } = run([item('a', 'full', [0, 2])], undefined, tl);
    expect(scheduled[0]).toMatchObject({ startMs: 0, endMs: 3000 });
  });

  it('ends with the reel: endMs is the duration and the exit finishes there', () => {
    const { scheduled } = run([item('a', 'overlay', [3, 4])]);
    const s = scheduled[0];
    if (s === undefined) throw new Error('not scheduled');
    expect(s.endMs).toBe(5000);
    expect(s.endMs).toBeLessThanOrEqual(timeline.durationMs);
    expect(s.exitMs).toBeGreaterThan(0);
    expect(s.endMs - s.exitMs).toBeGreaterThanOrEqual(s.startMs + s.entryMs);
  });

  it('clamps a window that runs past the reel', () => {
    const tl = timelineOf(
      [
        [0, 1000],
        [1000, 2000],
      ],
      1800,
    );
    expect(run([item('a', 'full', [0, 1])], undefined, tl).scheduled[0]?.endMs).toBe(1800);
  });

  it('skips unresolvable anchors and sorts by start', () => {
    const r = run([
      item('b', 'card', [3, 3]),
      item('x', 'card', [90, 91]),
      item('a', 'card', [0, 0]),
    ]);
    expect(r.scheduled.map((s) => s.item.id)).toEqual(['a', 'b']);
    expect(r.scheduled[1]?.index).toBe(0);
  });
});
