import type { BrollItem, Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { ScheduledBroll } from './broll-schedule.js';
import { brollEntrySounds, sourceMsAt } from './broll-sounds.js';
import { BROLL_STYLE_DEFAULTS } from './broll-style.js';

/** Source 0-1000 kept at output 0-1000, source 2000-3000 kept at output 1000-2000 (a cut). */
const timeline: Timeline = {
  durationMs: 2000,
  words: [],
  segments: [
    { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
    { sourceStartMs: 2000, sourceEndMs: 3000, outputStartMs: 1000 },
  ],
};

const base = BROLL_STYLE_DEFAULTS.transitions[BROLL_STYLE_DEFAULTS.defaultTransition];

function scheduled(
  over: { startMs?: number; sound?: string; leadMs?: number; plan?: string } = {},
): ScheduledBroll {
  if (base === undefined) throw new Error('no default transition');
  const item: BrollItem = {
    id: 'pic',
    path: '/p.jpg',
    anchor: { startWord: 0, endWord: 1 },
    layout: 'full',
    ...(over.plan === undefined ? {} : { sound: over.plan }),
  };
  return {
    item,
    index: 0,
    transitionId: 'slide',
    delayedByHook: false,
    startMs: over.startMs ?? 1200,
    endMs: 1900,
    entryMs: 300,
    exitMs: 300,
    entry: { ...base, sound: over.sound ?? 'whoosh', leadMs: over.leadMs ?? 120, gainDb: -10 },
  };
}

describe('sourceMsAt', () => {
  it('maps back across a cut; undefined past the end', () => {
    expect(sourceMsAt(timeline, 500)).toBe(500);
    expect(sourceMsAt(timeline, 1200)).toBe(2200);
    expect(sourceMsAt(timeline, 2000)).toBeUndefined();
  });
});

describe('brollEntrySounds', () => {
  const ids = ['whoosh', 'pop', 'ding'];
  const run = (item: ScheduledBroll) =>
    brollEntrySounds({ scheduled: [item], timeline, soundIds: ids });

  it('slide entry with leadMs 120 puts the whoosh 120 ms before the entry, in source time', () => {
    expect(run(scheduled())).toEqual([
      { id: 'broll-pic', trackId: 'whoosh', atMs: 2080, gainDb: -10 },
    ]);
  });

  it('a hook-delayed start is used as given (the schedule already moved it)', () => {
    expect(run(scheduled({ startMs: 1500, leadMs: 0 }))[0]?.atMs).toBe(2500);
  });

  it('never goes before output zero', () => {
    expect(run(scheduled({ startMs: 50 }))[0]?.atMs).toBe(0);
  });

  it('sound "none" gives nothing; a known plan sound wins; unknown plan sound uses the style', () => {
    expect(run(scheduled({ plan: 'none' }))).toEqual([]);
    expect(run(scheduled({ plan: 'ding' }))[0]?.trackId).toBe('ding');
    expect(run(scheduled({ plan: 'nope' }))[0]?.trackId).toBe('whoosh');
  });

  it('an unknown style sound, or "none", gives nothing', () => {
    expect(run(scheduled({ sound: 'missing' }))).toEqual([]);
    expect(run(scheduled({ sound: 'none' }))).toEqual([]);
  });

  it('trims the id to 40 characters', () => {
    const long = scheduled();
    const item = { ...long.item, id: 'x'.repeat(60) };
    const [sfx] = run({ ...long, item });
    expect(sfx?.id).toHaveLength(40);
  });

  it('a B-roll sound id that clashes with a plan sfx id gets -2', () => {
    const [sfx] = brollEntrySounds({
      scheduled: [scheduled()],
      timeline,
      soundIds: ids,
      takenIds: ['broll-pic'],
    });
    expect(sfx?.id).toBe('broll-pic-2');
  });

  it('two ids that trim to the same 40 characters stay unique and within 40', () => {
    const one = scheduled();
    const long = (tail: string): ScheduledBroll => ({
      ...one,
      item: { ...one.item, id: `${'x'.repeat(50)}${tail}` },
    });
    const sounds = brollEntrySounds({
      scheduled: [long('a'), long('b'), long('c')],
      timeline,
      soundIds: ids,
    });
    const named = sounds.map((sfx) => sfx.id);
    expect(new Set(named).size).toBe(3);
    expect(named.every((id) => id.length <= 40)).toBe(true);
    expect(named[1]?.endsWith('-2')).toBe(true);
    expect(named[2]?.endsWith('-3')).toBe(true);
  });
});
