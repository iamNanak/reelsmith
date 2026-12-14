import { describe, expect, it } from 'vitest';
import { createProgressTracker, parseProgressLine } from './ytdlp-progress.js';

describe('parseProgressLine', () => {
  it('reads a downloading line', () => {
    expect(parseProgressLine('RSP downloading 20841265 88869445 NA 137')).toEqual({
      status: 'downloading',
      downloaded: 20841265,
      total: 88869445,
      formatId: '137',
    });
  });
  it('reads a finished line', () => {
    expect(parseProgressLine('RSP finished 5555365 5555365 NA 140-9')).toEqual({
      status: 'finished',
      downloaded: 5555365,
      total: 5555365,
      formatId: '140-9',
    });
  });
  it('uses the estimate when the exact total is NA', () => {
    expect(parseProgressLine('RSP downloading 1024 NA 9000000 137')).toEqual({
      status: 'downloading',
      downloaded: 1024,
      total: 9000000,
      formatId: '137',
    });
  });
  it('leaves unknown numbers out', () => {
    expect(parseProgressLine('RSP downloading NA NA NA 137')).toEqual({
      status: 'downloading',
      formatId: '137',
    });
  });
  it.each([
    '',
    '[download] 12%',
    'RSPX downloading 1 2 3 4',
    'RSP',
    '/tmp/file.mp4',
    'RSP downloading 1 2',
  ])('ignores %j', (line) => {
    expect(parseProgressLine(line)).toBeUndefined();
  });
  it('tolerates surrounding whitespace', () => {
    expect(parseProgressLine('  RSP downloading 1 10 NA 137\r')?.formatId).toBe('137');
  });
});

describe('createProgressTracker', () => {
  const line = (s: string) => {
    const p = parseProgressLine(s);
    if (p === undefined) throw new Error('bad fixture');
    return p;
  };

  it('is undefined until something is known', () => {
    const t = createProgressTracker();
    expect(t.update(line('RSP downloading NA NA NA 137'))).toBeUndefined();
  });

  it('combines formats in sequence against the expected total', () => {
    const t = createProgressTracker(94424810);
    expect(t.update(line('RSP downloading 0 88869445 NA 137'))).toBe(0);
    const half = t.update(line('RSP downloading 44434722 88869445 NA 137'));
    expect(half).toBeCloseTo((44434722 / 94424810) * 95, 1);
    t.update(line('RSP finished 88869445 88869445 NA 137'));
    const audio = t.update(line('RSP downloading 2777682 5555365 NA 140-9'));
    expect(audio).toBeGreaterThan(half ?? 0);
    expect(t.update(line('RSP finished 5555365 5555365 NA 140-9'))).toBe(95);
  });

  it('never goes down and never passes 95', () => {
    const t = createProgressTracker(100);
    expect(t.update(line('RSP downloading 50 100 NA 1'))).toBeCloseTo(47.5, 5);
    expect(t.update(line('RSP downloading 20 100 NA 1'))).toBeCloseTo(47.5, 5);
    expect(t.update(line('RSP downloading 500 100 NA 1'))).toBe(95);
  });

  it('without an expected total, uses the per-format total of the first format', () => {
    const t = createProgressTracker();
    expect(t.update(line('RSP downloading 50 100 NA 137'))).toBeCloseTo(40, 5);
  });

  it('without an expected total, stays monotonic when a second format adds to the total', () => {
    const t = createProgressTracker();
    const first = t.update(line('RSP finished 100 100 NA 137')) ?? 0;
    expect(first).toBeLessThan(95);
    const next = t.update(line('RSP downloading 10 50 NA 140')) ?? 0;
    expect(next).toBeGreaterThanOrEqual(first);
    expect(t.update(line('RSP downloading 20 50 NA 140')) ?? 0).toBeGreaterThanOrEqual(next);
  });

  it('is undefined for a lone finished line with no sizes (range download)', () => {
    const t = createProgressTracker();
    expect(t.update(line('RSP finished NA NA NA 137'))).toBeUndefined();
  });
});
