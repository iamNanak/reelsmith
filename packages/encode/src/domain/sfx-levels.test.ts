import { describe, expect, it } from 'vitest';
import { DEFAULT_SFX_LEVELS, roleOf, voiceMatchedGainDb, voicePeakDb } from './sfx-levels.js';

const RATE = 1000;

/** A ms-per-sample signal: `level` inside the given ranges, `floor` elsewhere. */
function signal(lengthMs: number, parts: readonly [number, number, number][], floor = 0) {
  const samples = new Float32Array(lengthMs).fill(floor);
  for (const [start, end, level] of parts) samples.fill(level, start, end);
  return samples;
}

describe('voicePeakDb', () => {
  it('is the p95 of 50 ms window peaks over the kept words only', () => {
    // Twenty 50 ms windows inside words at 0.5, one at 1.0 (top 5 %), loud noise outside.
    const samples = signal(2000, [
      [0, 1000, 0.5],
      [950, 1000, 1],
      [1000, 2000, 0.9],
    ]);
    const db = voicePeakDb({ samples, sampleRate: RATE, ranges: [{ startMs: 0, endMs: 1000 }] });
    expect(db).toBeCloseTo(0, 5);
    const quiet = signal(2000, [[0, 1000, 0.5]]);
    const half = voicePeakDb({
      samples: quiet,
      sampleRate: RATE,
      ranges: [{ startMs: 0, endMs: 1000 }],
    });
    expect(half).toBeCloseTo(-6.02, 1);
  });

  it('is undefined with no word long enough for a window, or for silence', () => {
    const samples = signal(1000, [[0, 1000, 0.5]]);
    expect(voicePeakDb({ samples, sampleRate: RATE, ranges: [{ startMs: 0, endMs: 40 }] })).toBe(
      undefined,
    );
    const hiss = signal(1000, [], 0.0001);
    expect(
      voicePeakDb({ samples: hiss, sampleRate: RATE, ranges: [{ startMs: 0, endMs: 1000 }] }),
    ).toBe(undefined);
  });
});

describe('voiceMatchedGainDb', () => {
  const base = { voicePeakDb: -9, mixPeakDb: -4, planGainDb: -6 };

  it('puts each role its step under the voice: ui −14, whoosh −12, impact −8', () => {
    expect(DEFAULT_SFX_LEVELS).toEqual({ ui: -14, whoosh: -12, impact: -8 });
    // Peak lands at voice + step: −9 − 14 = −23 dBFS from a −4 dBFS sound → −19 dB.
    expect(voiceMatchedGainDb({ ...base, category: 'ui-click' })).toBe(-19);
    expect(voiceMatchedGainDb({ ...base, category: 'swoosh' })).toBe(-17);
    expect(voiceMatchedGainDb({ ...base, category: 'impact' })).toBe(-13);
  });

  it("reads the plan's gainDb as a trim on its default, and takes configured steps", () => {
    expect(voiceMatchedGainDb({ ...base, category: 'impact', planGainDb: -9 })).toBe(-16);
    expect(voiceMatchedGainDb({ ...base, category: 'impact', levels: { impact: -4 } })).toBe(-9);
  });

  it('never lifts a sound more than 6 dB, and maps categories to roles', () => {
    expect(voiceMatchedGainDb({ ...base, voicePeakDb: 0, mixPeakDb: -30, category: 'pop' })).toBe(
      6,
    );
    expect(['whoosh', 'swoosh', 'riser'].map(roleOf)).toEqual(['whoosh', 'whoosh', 'whoosh']);
    expect(['pop', 'ui-click', 'tick', 'ding', 'boing'].map(roleOf)).toEqual([
      'ui',
      'ui',
      'ui',
      'ui',
      'ui',
    ]);
    expect(roleOf('impact')).toBe('impact');
  });
});
