import { describe, expect, it } from 'vitest';
import { ANALYSIS, plan } from '../../test/auto-motion-fixture.js';
import { beatIssues } from './beat-issues.js';

// 120 bpm from 0 ms: a beat every 500 ms in the reel.
const clear = { id: 'legend', bpm: 120, firstBeatMs: 0, durationMs: 60_000, beatStrength: 1.48 };
const unclear = { ...clear, id: 'lofi', beatStrength: 1.07 };

/** Cuts that land at the given OUTPUT times, each removing 100 ms of the source. */
function cutsAt(outputTimes: readonly number[], trackId?: string) {
  const cuts = outputTimes.map((out, i) => {
    const startMs = out + i * 100;
    return { id: `c${String(i)}`, range: { startMs, endMs: startMs + 100 }, reason: 'manual' };
  });
  const music = trackId === undefined ? undefined : { id: 'm', trackId };
  return plan({ cuts, audio: music === undefined ? {} : { music } });
}
const issues = (outputTimes: readonly number[], trackId?: string) =>
  beatIssues({ plan: cutsAt(outputTimes, trackId), analysis: ANALYSIS, tracks: [clear, unclear] });

describe('beatIssues', () => {
  it('warns about a cut 200 ms from the nearest beat, naming that beat', () => {
    const [issue, ...rest] = issues([1200], 'legend');
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'warning', code: 'CUT_OFF_BEAT', path: 'cuts' });
    expect(issue?.hint).toContain('1.0 s');
    expect(issue?.hint).toContain('if the words allow');
  });

  it('stays silent for a cut 100 ms from a beat', () => {
    expect(issues([1100], 'legend')).toEqual([]);
  });

  it('stays silent with no music, an unclear beat, or no cuts', () => {
    expect(issues([1200])).toEqual([]);
    expect(issues([1200], 'lofi')).toEqual([]);
    expect(issues([], 'legend')).toEqual([]);
  });

  it('stays silent when only 1 of 3 cuts is off the beat', () => {
    expect(issues([1200, 3000, 5000], 'legend')).toEqual([]);
  });

  it('warns when 2 of 3 cuts are off the beat, and when 3 of 3 are', () => {
    expect(issues([1200, 3200, 5000], 'legend')).toHaveLength(1);
    expect(issues([1200, 3200, 5200], 'legend')).toHaveLength(1);
  });

  it('gives one issue for many off-beat cuts, listing the first three', () => {
    const found = issues([1200, 3200, 5200, 7200, 9200, 11_200], 'legend');
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain('6 cuts');
    expect(found[0]?.message).toContain('1.2 s, 3.2 s, 5.2 s');
    expect(found[0]?.message).not.toContain('7.2 s');
  });
});
