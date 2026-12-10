import { describe, expect, it } from 'vitest';
import type { ScheduledCue } from '../domain/cue-schedule.js';
import { windowAfterHook } from '../domain/hook-wins.js';
import { reportCues } from './report-cues.js';

function cue(id: string, visibleFromMs: number, visibleToMs: number): ScheduledCue {
  return {
    id,
    slot: 'featured',
    visibleFromMs,
    visibleToMs,
    startMs: visibleFromMs,
    anchorStartMs: visibleFromMs,
    anchorEndMs: visibleToMs,
    endMs: visibleToMs,
    markers: {} as ScheduledCue['markers'],
  };
}

describe('reportCues', () => {
  it('reports cues as scheduled when no split covers them', () => {
    const { events, issues } = reportCues([cue('a', 0, 500)], [{ startMs: 600, endMs: 900 }]);
    expect(events).toEqual([{ slot: 'featured', id: 'a', startMs: 0, endMs: 500 }]);
    expect(issues).toEqual([]);
  });

  it('trims, splits or drops what a split covers, and warns CUE_IN_SPLIT', () => {
    const { events, issues } = reportCues(
      [cue('trim', 0, 1500), cue('around', 2000, 4000), cue('gone', 5100, 5400)],
      [
        { startMs: 1000, endMs: 2500 },
        { startMs: 3000, endMs: 3500 },
        { startMs: 5000, endMs: 6000 },
      ],
    );
    expect(events.map((e) => [e.id, e.startMs, e.endMs])).toEqual([
      ['trim', 0, 1000],
      ['around', 2500, 3000],
      ['around', 3500, 4000],
    ]);
    expect(issues.map((i) => i.code)).toEqual(['CUE_IN_SPLIT']);
    expect(issues[0]?.message).toContain('trim, around, gone');
  });

  it('keeps the hook card whole once a split in its time starts after it (edge case 26)', () => {
    const hook = { ...cue('hook', 0, 3300), slot: 'hook' };
    const split = windowAfterHook({ startMs: 1000, endMs: 5000 }, 3300);
    const { events, issues } = reportCues([hook], split === undefined ? [] : [split]);
    expect(events).toEqual([{ slot: 'hook', id: 'hook', startMs: 0, endMs: 3300 }]);
    expect(issues).toEqual([]);
  });
});
