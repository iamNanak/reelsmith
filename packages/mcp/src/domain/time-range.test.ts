import { describe, expect, it } from 'vitest';
import { checkRange, parseTimestamp, rangeLabel } from './time-range.js';

const MAX = 3 * 3600;

describe('parseTimestamp', () => {
  const good: Array<[string | number, number]> = [
    ['75', 75],
    ['0', 0],
    ['1:15', 75],
    ['01:05', 65],
    ['1:02:03', 3723],
    ['0:00:30.5', 30.5],
    ['12.5', 12.5],
    ['1:30.5', 90.5],
    [' 1:15 ', 75],
    [75, 75],
    [0, 0],
    [12.5, 12.5],
  ];
  it.each(good)('%j -> %d', (input, sec) => {
    expect(parseTimestamp(input)).toEqual({ ok: true, value: sec });
  });

  const bad: Array<string | number> = [
    '',
    'abc',
    '-5',
    -5,
    '1:75',
    '1:60:00',
    '1:2:3:4',
    '1::5',
    '1:30.',
    '1.5:30',
    '1:30.5.5',
    ':30',
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ];
  it.each(bad)('%j is LINK_RANGE_INVALID', (input) => {
    const result = parseTimestamp(input);
    expect(!result.ok && result.error.code).toBe('LINK_RANGE_INVALID');
    expect(!result.ok && result.error.hint).toBeTruthy();
  });
});

describe('checkRange', () => {
  const run = (r: { fromSec?: number; toSec?: number }, duration = 343, max = MAX) =>
    checkRange(r, duration, max);

  it('accepts a normal range', () => {
    expect(run({ fromSec: 60, toSec: 80 })).toEqual({
      ok: true,
      value: { fromSec: 60, toSec: 80 },
    });
  });
  it('only from: to is the end', () => {
    expect(run({ fromSec: 60 })).toEqual({ ok: true, value: { fromSec: 60, toSec: 343 } });
  });
  it('only to: from is 0', () => {
    expect(run({ toSec: 30 })).toEqual({ ok: true, value: { fromSec: 0, toSec: 30 } });
  });
  it('no range on a short video means the whole video', () => {
    expect(run({})).toEqual({ ok: true, value: undefined });
  });
  it('no range on a video over the maximum is LINK_TOO_LONG with a hint', () => {
    const result = run({}, MAX + 1);
    expect(!result.ok && result.error.code).toBe('LINK_TOO_LONG');
    expect(!result.ok && result.error.hint).toBe(
      'Pick a part shorter than 3 hours with from and to.',
    );
  });
  it('exactly the maximum with no range is fine', () => {
    expect(run({}, MAX).ok).toBe(true);
  });
  it('a long video with a range inside the maximum is fine', () => {
    expect(run({ fromSec: 0, toSec: 600 }, MAX * 2)).toEqual({
      ok: true,
      value: { fromSec: 0, toSec: 600 },
    });
  });
  it('a range longer than the maximum is LINK_TOO_LONG', () => {
    const result = run({ fromSec: 0, toSec: MAX + 5 }, MAX * 2);
    expect(!result.ok && result.error.code).toBe('LINK_TOO_LONG');
  });
  it('from equal to to is invalid', () => {
    const result = run({ fromSec: 10, toSec: 10 });
    expect(!result.ok && result.error.code).toBe('LINK_RANGE_INVALID');
  });
  it('from after to is invalid', () => {
    expect(run({ fromSec: 20, toSec: 10 }).ok).toBe(false);
  });
  it('a 0.5 s range is too short', () => {
    expect(run({ fromSec: 10, toSec: 10.5 }).ok).toBe(false);
  });
  it('a 1 s range is fine', () => {
    expect(run({ fromSec: 10, toSec: 11 }).ok).toBe(true);
  });
  it('to beyond the end within 0.5 s is clamped to the duration', () => {
    expect(run({ fromSec: 300, toSec: 343.4 })).toEqual({
      ok: true,
      value: { fromSec: 300, toSec: 343 },
    });
    expect(run({ fromSec: 300, toSec: 343.5 }).ok).toBe(true);
  });
  it('to beyond the end by more than 0.5 s is invalid', () => {
    const result = run({ fromSec: 300, toSec: 343.6 });
    expect(!result.ok && result.error.code).toBe('LINK_RANGE_INVALID');
  });
  it('from at or past the end is invalid', () => {
    expect(run({ fromSec: 343 }).ok).toBe(false);
    expect(run({ fromSec: 400 }).ok).toBe(false);
  });
  it('negative from is invalid', () => {
    expect(run({ fromSec: -1, toSec: 10 }).ok).toBe(false);
  });
});

describe('rangeLabel', () => {
  it('uses whole numbers when whole and one decimal otherwise, never colons', () => {
    expect(rangeLabel(60, 80)).toBe('60-80');
    expect(rangeLabel(12.5, 80)).toBe('12.5-80');
    expect(rangeLabel(0, 30.04)).toBe('0-30');
    expect(rangeLabel(1.25, 2.75)).toBe('1.3-2.8');
    expect(rangeLabel(60, 80)).not.toContain(':');
  });
});
