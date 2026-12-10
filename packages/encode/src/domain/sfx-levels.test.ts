import { describe, expect, it } from 'vitest';
import { K_RATE, kWeight } from './k-loudness.js';
import {
  DEFAULT_SFX_LEVELS,
  FALLBACK_VOICE,
  LOUDNESS_CALIBRATION_DB,
  roleOf,
  voiceLoudnessAt,
  voiceMatchedGainDb,
  voicePeakDb,
  wordsLoudness,
  type Voice,
} from './sfx-levels.js';

const at = (ms: number) => (ms * K_RATE) / 1000;

/** `level` inside the given ms ranges, `floor` elsewhere, 48 kHz. */
function signal(lengthMs: number, parts: readonly [number, number, number][], floor = 0) {
  const samples = new Float32Array(at(lengthMs)).fill(floor);
  for (const [start, end, level] of parts) samples.fill(level, at(start), at(end));
  return samples;
}

/** A 1 kHz tone at `amp` inside the ranges: reads `20·log10(amp)` LUFS. */
function tone(lengthMs: number, parts: readonly [number, number, number][]): Float32Array {
  const samples = new Float32Array(at(lengthMs));
  for (const [start, end, amp] of parts) {
    for (let i = at(start); i < at(end); i += 1)
      samples[i] = amp * Math.sin((2 * Math.PI * i) / 48);
  }
  return samples;
}

const voiceOf = (samples: Float32Array, words: Voice['words']): Voice => ({
  samples,
  weighted: kWeight(samples),
  words,
});

describe('voicePeakDb', () => {
  it('is the p95 of 50 ms window peaks over the kept words only', () => {
    // Twenty 50 ms windows inside words at 0.5, one at 1.0 (top 5 %), loud noise outside.
    const samples = signal(2000, [
      [0, 1000, 0.5],
      [950, 1000, 1],
      [1000, 2000, 0.9],
    ]);
    expect(voicePeakDb({ samples, words: [{ startMs: 0, endMs: 1000 }] })).toBeCloseTo(0, 5);
    const quiet = signal(2000, [[0, 1000, 0.5]]);
    expect(voicePeakDb({ samples: quiet, words: [{ startMs: 0, endMs: 1000 }] })).toBeCloseTo(
      -6.02,
      1,
    );
  });

  it('is undefined with no word long enough for a window, or for silence', () => {
    const samples = signal(1000, [[0, 1000, 0.5]]);
    expect(voicePeakDb({ samples, words: [{ startMs: 0, endMs: 40 }] })).toBe(undefined);
    expect(voicePeakDb({ samples: signal(1000, []), words: [{ startMs: 0, endMs: 1000 }] })).toBe(
      undefined,
    );
  });
});

describe('voiceLoudnessAt', () => {
  // Quiet talk for 4 s, loud talk for 4 s, then 6 s of silence.
  const voice = voiceOf(
    tone(14_000, [
      [0, 4000, 0.05],
      [4000, 8000, 0.2],
    ]),
    [
      { startMs: 0, endMs: 4000 },
      { startMs: 4000, endMs: 8000 },
    ],
  );

  it('is the short-term (3 s) loudness around the moment, so it follows the voice', () => {
    expect(voiceLoudnessAt(voice, 2000)).toBeCloseTo(-26, 0);
    expect(voiceLoudnessAt(voice, 6000)).toBeCloseTo(-14, 0);
  });

  it("falls back to the words' level in a long pause, and to a typical voice in silence", () => {
    const words = wordsLoudness(voice) ?? 0;
    expect(words).toBeGreaterThan(-19);
    expect(words).toBeLessThan(-16);
    expect(voiceLoudnessAt(voice, 12_000)).toBe(words);
    const mute = voiceOf(signal(4000, []), [{ startMs: 0, endMs: 4000 }]);
    expect(voiceLoudnessAt(mute, 2000)).toBe(FALLBACK_VOICE.lufs);
  });
});

describe('voiceMatchedGainDb', () => {
  const c = LOUDNESS_CALIBRATION_DB;
  const base = { voiceLufs: -16, voicePeakDb: -4, mixPeakDb: -4, activeLufs: -12, planGainDb: -6 };
  const round = (x: number) => Math.round(x * 100) / 100;

  it("puts each role's loudness its step under the voice: ui −14, whoosh −12, impact −8", () => {
    expect(DEFAULT_SFX_LEVELS).toEqual({ ui: -14, whoosh: -12, impact: -8 });
    // −16 − 14 = −30 LUFS from a −12 LUFS sound → −18 dB (plus the calibration).
    expect(voiceMatchedGainDb({ ...base, category: 'ui-click' })).toBe(round(-18 + c));
    expect(voiceMatchedGainDb({ ...base, category: 'swoosh' })).toBe(round(-16 + c));
    expect(voiceMatchedGainDb({ ...base, category: 'impact' })).toBe(round(-12 + c));
  });

  it('levels a dense sound and a short one with equal peaks apart by their loudness', () => {
    const dense = voiceMatchedGainDb({ ...base, category: 'swoosh', activeLufs: -6 });
    const short = voiceMatchedGainDb({ ...base, category: 'swoosh', activeLufs: -16 });
    expect(round(short - dense)).toBe(10);
  });

  it("reads the plan's gainDb as a trim on its default, and takes configured steps", () => {
    expect(voiceMatchedGainDb({ ...base, category: 'impact', planGainDb: -9 })).toBe(
      round(-15 + c),
    );
    expect(voiceMatchedGainDb({ ...base, category: 'impact', levels: { impact: -4 } })).toBe(
      round(-8 + c),
    );
  });

  it("never lets a hit's peak pass the voice's peak, nor lifts it more than 6 dB", () => {
    const loud = { ...base, category: 'impact', voiceLufs: -6, voicePeakDb: -8 };
    expect(voiceMatchedGainDb(loud)).toBe(-4);
    const faint = { ...base, category: 'pop', voiceLufs: 0, voicePeakDb: 0, activeLufs: -40 };
    expect(voiceMatchedGainDb({ ...faint, mixPeakDb: -30 })).toBe(6);
  });

  it('maps categories to roles, unknown ones to ui', () => {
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
