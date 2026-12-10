import { buildTimeline, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { ANALYSIS, accents, bases, plan, run, WORDS } from '../../test/auto-motion-fixture.js';
import { BEAT_WINDOW_MS, beatGrid } from './auto-motion-beats.js';
import { autoMotion } from './auto-motion.js';

// 100 bpm from 118 ms: a beat every 600 ms. Words start every 700 ms, so some land near one.
const clear = { id: 'legend', bpm: 100, firstBeatMs: 118, durationMs: 60_000, beatStrength: 1.48 };
const unclear = { ...clear, id: 'lofi', beatStrength: 1.07 };
const withMusic = (trackId: string): EditPlan => plan({ audio: { music: { id: 'm', trackId } } });
const isBeat = (ms: number) => (ms - 118) % 600 === 0;
const nearestOnset = (ms: number) => Math.min(...WORDS.map((w) => Math.abs(w.range.startMs - ms)));

describe('auto motion on the beat', () => {
  it('reads the grid only for catalogue music with a clear beat', () => {
    const timeline = (p: EditPlan) => buildTimeline(p, ANALYSIS);
    const on = withMusic('legend');
    expect(beatGrid(on, timeline(on), [clear]).beats.slice(0, 3)).toEqual([118, 718, 1318]);
    const lofi = withMusic('lofi');
    expect(beatGrid(lofi, timeline(lofi), [unclear])).toEqual({ snap: 'unclear-beat', beats: [] });
    expect(beatGrid(plan(), timeline(plan()), [clear]).snap).toBe('no-music');
  });

  it('moves accents and camera starts onto a beat within 120 ms, never further off their word', () => {
    const out = run(withMusic('legend'), 'punchy', { tracks: [clear] });
    const before = run(withMusic('legend'), 'punchy');
    const starts = [...accents(out), ...bases(out)].map((m) => m.range.startMs);
    expect(starts.filter(isBeat).length).toBeGreaterThan(
      [...accents(before), ...bases(before)].map((m) => m.range.startMs).filter(isBeat).length,
    );
    for (const accent of accents(out)) {
      expect(nearestOnset(accent.range.startMs)).toBeLessThanOrEqual(BEAT_WINDOW_MS);
    }
  });

  it('puts whooshes and impacts on the beat too', () => {
    const out = run(withMusic('legend'), 'punchy', { tracks: [clear] });
    const hits = accents(out).filter((m) => isBeat(m.range.startMs));
    expect(hits.length).toBeGreaterThan(0);
    const sfx = (out.audio.sfx ?? []).filter((s) => s.id.startsWith('auto-'));
    for (const hit of hits) {
      const near = sfx.find((s) => Math.abs(s.atMs - hit.range.startMs) <= 200);
      if (near !== undefined) expect(hit.range.startMs - near.atMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('leaves everything where it was when the beat is unclear, and says so', () => {
    const lofi = withMusic('lofi');
    const snapped = autoMotion({
      plan: lofi,
      analysis: ANALYSIS,
      intensity: 'normal',
      sounds: [],
      tracks: [unclear],
    });
    const plain = autoMotion({ plan: lofi, analysis: ANALYSIS, intensity: 'normal', sounds: [] });
    expect(snapped.moves).toEqual(plain.moves);
    expect(snapped.beatSnap).toBe('unclear-beat');
    expect(plain.beatSnap).toBe('no-music');
  });
});
