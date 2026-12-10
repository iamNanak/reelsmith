import { buildTimeline, toOutputMs, type EditPlan, type Sfx } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  ANALYSIS,
  accents,
  bases,
  cue,
  plan,
  run,
  SOUNDS,
  WORDS,
} from '../../test/auto-motion-fixture.js';
import { autoMotion } from './auto-motion.js';
import { MOTION_INTENSITIES } from './auto-motion-profile.js';

const sfx = (p: EditPlan): Sfx[] => (p.audio.sfx ?? []).filter((s) => s.id.startsWith('auto-'));
const peakOf = (id: string) => SOUNDS.find((s) => s.id === id)?.peakAtMs ?? 0;
const categoryOf = (id: string) => SOUNDS.find((s) => s.id === id)?.category;
const cuts = [
  { id: 'c-long', range: { startMs: 9000, endMs: 10_400 }, reason: 'dead-air' },
  { id: 'c-short', range: { startMs: 30_100, endMs: 30_400 }, reason: 'dead-air' },
];

describe('auto motion sound effects', () => {
  it('keeps 6 to 12 hits a minute and spaces them out', () => {
    const p = plan({ style: { id: 'mural', slots: { hook: { text: 'x' }, featured: [] } } });
    for (const intensity of MOTION_INTENSITIES) {
      const out = run(p, intensity);
      const timeline = buildTimeline(out, ANALYSIS);
      const perMinute = (sfx(out).length * 60_000) / timeline.durationMs;
      expect(perMinute, intensity).toBeLessThanOrEqual(12);
      if (intensity !== 'subtle') expect(perMinute, intensity).toBeGreaterThanOrEqual(6);
    }
  });

  it('leaves cuts dry: no sound starts or peaks within 150 ms of one', () => {
    const out = run(plan({ cuts }), 'punchy');
    const timeline = buildTimeline(out, ANALYSIS);
    const joins = timeline.segments.slice(1).map((s) => s.outputStartMs);
    expect(joins.length).toBe(2);
    for (const s of sfx(out)) {
      const start = toOutputMs(timeline, s.atMs) ?? -1;
      const peak = start + peakOf(s.trackId);
      expect(
        joins.every((j) => j <= start - 150 || j >= peak + 150),
        s.trackId,
      ).toBe(true);
    }
  });

  it('starts only emphasis hits on a word onset; whooshes on zooms clear the words', () => {
    const out = run(plan(), 'punchy');
    const onsets = WORDS.map((w) => w.range.startMs);
    const hits = new Set(accents(out).map((m) => m.range.startMs));
    for (const s of sfx(out)) {
      const peak = s.atMs + peakOf(s.trackId);
      if (categoryOf(s.trackId) !== 'swoosh') continue;
      if (bases(out).some((m) => m.kind === 'punch-in' && Math.abs(m.range.startMs - peak) < 2)) {
        continue;
      }
      expect(hits.has(peak)).toBe(false);
      expect(
        onsets.every((o) => Math.abs(o - s.atMs) >= 80),
        String(s.atMs),
      ).toBe(true);
    }
  });

  it('lands an impact on each hit accent and a pop on each punch', () => {
    const out = run(plan(), 'punchy');
    const at = (ms: number) => sfx(out).find((s) => s.atMs + peakOf(s.trackId) === ms);
    for (const accent of accents(out)) {
      const sound = at(accent.range.startMs);
      if (sound === undefined) continue;
      expect(categoryOf(sound.trackId)).toBe(accent.kind === 'hit' ? 'impact' : 'pop');
    }
    expect(sfx(out).some((s) => categoryOf(s.trackId) === 'impact')).toBe(true);
  });

  it('never plays the same file twice in a row, and never picks an old alias', () => {
    const p = plan({
      style: {
        id: 'mural',
        slots: { featured: [5, 12, 20, 33, 44].map((w) => cue(`f${String(w)}`, w)) },
      },
    });
    const ids = sfx(run(p, 'punchy')).map((s) => s.trackId);
    expect(ids.length).toBeGreaterThan(3);
    ids.slice(1).forEach((id, k) => {
      expect(id).not.toBe(ids[k]);
    });
    expect(ids.some((id) => id === 'whoosh' || id === 'ding')).toBe(false);
  });

  it('keeps 2 slots a minute from whooshes, 1 of them for a pop or swoosh, when cards would fill the budget', () => {
    const cards = (featured: readonly number[]) =>
      plan({
        style: {
          id: 'mural',
          slots: { hook: { text: 'x' }, featured: featured.map((w) => cue(`f${String(w)}`, w)) },
        },
      });
    const busy = cards([3, 8, 13, 18, 23, 28, 33, 38, 43, 48, 53]);
    const out = run(busy, 'normal');
    const kinds = sfx(out).map((s) => categoryOf(s.trackId));
    const minutes = buildTimeline(out, ANALYSIS).durationMs / 60_000;
    const budget = Math.floor(9 * minutes);
    expect(kinds.length).toBe(budget);
    expect(kinds.filter((k) => k !== 'whoosh').length).toBeGreaterThanOrEqual(
      Math.ceil(2 * minutes),
    );
    const light = kinds.filter((k) => k === 'pop' || k === 'swoosh').length;
    expect(light).toBeGreaterThanOrEqual(Math.ceil(minutes));
    // The user's own whoosh counts against the cards' share.
    const mine = { id: 'mine', trackId: 'whoosh', atMs: 20_000, gainDb: -6 };
    const withMine = run({ ...busy, audio: { ...busy.audio, sfx: [mine] } }, 'normal');
    const whooshes = sfx(withMine).filter((x) => categoryOf(x.trackId) === 'whoosh').length;
    expect(whooshes + 1).toBeLessThanOrEqual(budget - Math.ceil(2 * minutes));
    // With nothing else to sound, the kept slots go back to the cards.
    const only = autoMotion({
      plan: busy,
      analysis: ANALYSIS,
      intensity: 'normal',
      sounds: SOUNDS.filter((x) => x.category === 'whoosh'),
    });
    expect(only.sfx.length).toBe(budget);
  });

  it('opens the hook card at 0 and writes the profile gain: role level at normal', () => {
    const out = run(plan({ style: { id: 'mural', slots: { hook: { text: '3 mistakes' } } } }));
    expect(sfx(out)[0]?.atMs).toBe(0);
    expect(sfx(out).every((s) => s.gainDb === -6)).toBe(true);
    expect(sfx(run(plan(), 'subtle')).every((s) => s.gainDb === -9)).toBe(true);
  });

  it('treats an old id the user placed as its kit file when rotating', () => {
    const mine = { id: 'mine', trackId: 'whoosh', atMs: 1000, gainDb: -6 };
    const out = run(plan({ audio: { sfx: [mine] } }));
    const next = sfx(out).find((s) => s.atMs > 1000);
    expect(next?.trackId).not.toBe('whoosh-1');
  });

  it('adds no sound when the kit has nothing that fits', () => {
    const result = autoMotion({
      plan: plan({ cuts }),
      analysis: ANALYSIS,
      intensity: 'punchy',
      sounds: [{ id: 'ding-9', category: 'ding' }],
    });
    expect(result.sfx).toEqual([]);
    expect(result.added.sfx).toBe(0);
  });
});
