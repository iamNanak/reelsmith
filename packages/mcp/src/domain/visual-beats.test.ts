import { buildTimeline, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { ANALYSIS, plan } from '../../test/auto-motion-fixture.js';
import { beatGrid } from './auto-motion-beats.js';
import { visualBeatsMs } from './visual-beats.js';

// 100 bpm from 118 ms: a beat every 600 ms of the reel.
const clear = { id: 'legend', bpm: 100, firstBeatMs: 118, durationMs: 60_000, beatStrength: 1.48 };
const unclear = { ...clear, id: 'lofi', beatStrength: 1.07 };
const unmeasured = { id: 'old', bpm: 100, firstBeatMs: 118, durationMs: 60_000 };
const withMusic = (trackId: string, extra: Partial<EditPlan> = {}): EditPlan =>
  plan({ audio: { music: { id: 'm', trackId } }, ...extra });
const beats = (p: EditPlan) =>
  visualBeatsMs(p, buildTimeline(p, ANALYSIS), [clear, unclear, unmeasured]);

describe('visualBeatsMs', () => {
  it("gives the music's beats on the reel's output clock, sorted", () => {
    expect(beats(withMusic('legend'))?.slice(0, 3)).toEqual([118, 718, 1318]);
  });

  it('sends no beats without music, for a track not in the catalogue, or with an unclear beat', () => {
    expect(beats(plan())).toBeUndefined();
    expect(beats(withMusic('missing'))).toBeUndefined();
    expect(beats(withMusic('lofi'))).toBeUndefined();
    expect(beats(withMusic('old'))).toBeUndefined();
  });

  it("are beatGrid's beats in output time when the reel has cuts", () => {
    const cut = withMusic('legend', {
      cuts: [{ id: 'c', range: { startMs: 2000, endMs: 2450 }, reason: 'manual' }],
    });
    const timeline = buildTimeline(cut, ANALYSIS);
    const output = visualBeatsMs(cut, timeline, [clear]) ?? [];
    // Output beats stay 600 ms apart across the cut; their source times jump over it.
    expect(output.slice(0, 5)).toEqual([118, 718, 1318, 1918, 2518]);
    expect(beatGrid(cut, timeline, [clear]).beats).toHaveLength(output.length);
  });
});
