import type { TimeRange } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  levelsDb,
  silentRuns,
  voiceOffsetMs,
  voiceOnsetMs,
  voiceThreshold,
  type VoiceLevels,
} from './voice-levels.js';

/** −20 dBFS inside the voiced ranges, −60 elsewhere, 10 ms frames. */
function levelsFrom(durationMs: number, voiced: readonly TimeRange[]): VoiceLevels {
  const db = new Float32Array(durationMs / 10).map((_, f) =>
    voiced.some((r) => f * 10 >= r.startMs && f * 10 < r.endMs) ? -20 : -60,
  );
  return { frameMs: 10, db };
}

describe('levelsDb', () => {
  it('reads a full-scale tone near 0 dBFS and silence at the floor', () => {
    const samples = new Int16Array(1600);
    for (let k = 0; k < 800; k++) samples[k] = k % 2 === 0 ? 32767 : -32767;
    const { db, frameMs } = levelsDb(samples, 16_000);
    expect(frameMs).toBe(10);
    expect(db).toHaveLength(10);
    expect(db[2]).toBeGreaterThan(-1);
    expect(db[8]).toBe(-120);
  });
});

describe('voiceThreshold', () => {
  it('keeps −37 dB on a quiet recording and rises over a loud noise floor', () => {
    expect(voiceThreshold(levelsFrom(1000, [{ startMs: 0, endMs: 500 }]))).toBe(-37);
    const noisy = { frameMs: 10, db: new Float32Array(100).fill(-40) };
    expect(voiceThreshold(noisy)).toBe(-26);
  });
});

describe('voice onset and offset', () => {
  const levels = levelsFrom(2000, [{ startMs: 400, endMs: 1200 }]);
  const within = { startMs: 0, endMs: 2000 };
  it('finds where the voice starts and stops', () => {
    expect(voiceOnsetMs({ levels, thresholdDb: -37, within })).toBe(400);
    expect(voiceOffsetMs({ levels, thresholdDb: -37, within })).toBe(1200);
  });

  it('ignores a click shorter than 30 ms', () => {
    const clicky = levelsFrom(2000, [{ startMs: 100, endMs: 120 }]);
    expect(voiceOnsetMs({ levels: clicky, thresholdDb: -37, within })).toBeUndefined();
  });
});

describe('silentRuns', () => {
  it('returns pauses at least minMs long and bridges a short click', () => {
    const levels = levelsFrom(3000, [
      { startMs: 0, endMs: 500 },
      { startMs: 900, endMs: 930 },
      { startMs: 1300, endMs: 2000 },
      { startMs: 2100, endMs: 3000 },
    ]);
    const runs = silentRuns({ levels, thresholdDb: -37, within: { startMs: 0, endMs: 3000 } }, 150);
    expect(runs).toEqual([{ startMs: 500, endMs: 1300 }]);
  });
});
