import type { TimelineSegment } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  AUTO_KINDS,
  hardCutsMs,
  MIN_GAP_MS,
  scheduleTransitions,
  transitionAt,
} from './transition-schedule.js';

const rate = { num: 30, den: 1 };

/** Kept 2 s stretches with a 1 s cut between each, for `count` segments. */
function segments(count: number): TimelineSegment[] {
  return Array.from({ length: count }, (_, i) => ({
    sourceStartMs: i * 3000,
    sourceEndMs: i * 3000 + 2000,
    outputStartMs: i * 2000,
  }));
}

describe('hardCutsMs', () => {
  it('finds joins where the source jumps, not where it continues', () => {
    const joined: TimelineSegment[] = [
      { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
      { sourceStartMs: 1000, sourceEndMs: 2000, outputStartMs: 1000 },
      { sourceStartMs: 2500, sourceEndMs: 3000, outputStartMs: 2000 },
    ];
    expect(hardCutsMs(joined)).toEqual([2000]);
  });
});

describe('scheduleTransitions', () => {
  const base = { segments: segments(20), durationMs: 40_000, rate };

  it('schedules nothing for none', () => {
    expect(scheduleTransitions({ ...base, mode: 'none' })).toEqual([]);
  });

  it('keeps most cuts plain: at least MIN_GAP_MS apart and clear of the ends', () => {
    const schedule = scheduleTransitions({ ...base, mode: 'auto' });
    expect(hardCutsMs(base.segments)).toHaveLength(19);
    expect(schedule.length).toBeGreaterThan(1);
    expect(schedule.length).toBeLessThan(8);
    const times = schedule.map((t) => (t.cutFrame * 1000) / 30);
    times.slice(1).forEach((ms, i) => {
      expect(ms - (times[i] ?? 0)).toBeGreaterThanOrEqual(MIN_GAP_MS);
    });
    expect(times[0]).toBeGreaterThanOrEqual(1500);
    expect(times.at(-1)).toBeLessThanOrEqual(40_000 - 1500);
  });

  it('rotates the calm kinds on auto, and uses the chosen kind otherwise', () => {
    const auto = scheduleTransitions({ ...base, mode: 'auto' });
    expect(auto.map((t) => t.kind)).toEqual(auto.map((_, i) => AUTO_KINDS[i % AUTO_KINDS.length]));
    const glitch = scheduleTransitions({ ...base, mode: 'glitch' });
    expect(glitch.every((t) => t.kind === 'glitch')).toBe(true);
    expect(glitch.map((t) => t.cutFrame)).toEqual(auto.map((t) => t.cutFrame));
  });

  it('lasts about 160 ms each side of the cut', () => {
    const [first] = scheduleTransitions({ ...base, mode: 'blur' });
    expect(first?.halfFrames).toBe(5);
  });
});

describe('transitionAt', () => {
  const schedule = scheduleTransitions({
    segments: segments(4),
    durationMs: 8000,
    rate,
    mode: 'blur',
  });
  const cut = schedule[0]?.cutFrame ?? 0;

  it('covers the frames either side of the cut, phase −1 to 1', () => {
    expect(cut).toBe(60);
    expect(transitionAt(schedule, cut - 6)).toBeUndefined();
    expect(transitionAt(schedule, cut - 5)?.phase).toBeCloseTo(-0.9, 6);
    expect(transitionAt(schedule, cut - 1)?.phase).toBeCloseTo(-0.1, 6);
    expect(transitionAt(schedule, cut)?.phase).toBeCloseTo(0.1, 6);
    expect(transitionAt(schedule, cut + 4)?.phase).toBeCloseTo(0.9, 6);
    expect(transitionAt(schedule, cut + 5)).toBeUndefined();
  });
});
