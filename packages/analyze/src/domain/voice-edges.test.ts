import type { Cut, TimeRange, TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { snapCutEdges, tightenPauses } from './voice-edges.js';
import type { VoiceLevels } from './voice-levels.js';

/** −20 dBFS inside the voiced ranges, −60 elsewhere, 10 ms frames. */
function levelsFrom(durationMs: number, voiced: readonly TimeRange[]): VoiceLevels {
  const db = new Float32Array(durationMs / 10).map((_, f) =>
    voiced.some((r) => f * 10 >= r.startMs && f * 10 < r.endMs) ? -20 : -60,
  );
  return { frameMs: 10, db };
}

function word(i: number, text: string, [startMs, endMs]: [number, number]): TranscriptWord {
  return { i, text, range: { startMs, endMs }, confidence: 0.9, filler: false };
}

const cut = (startMs: number, endMs: number): Cut => ({
  id: 'cut-1',
  range: { startMs, endMs },
  reason: 'dead-air',
});

describe('snapCutEdges', () => {
  const words = [word(0, 'hello', [200, 1000]), word(1, 'world', [3000, 3600])];

  it('moves the cut start past a voice whisper timed short, and the end to the onset', () => {
    // The voice of "hello" runs to 1300 ms; "world" really starts at 2900 ms.
    const levels = levelsFrom(4000, [
      { startMs: 200, endMs: 1300 },
      { startMs: 2900, endMs: 3600 },
    ]);
    const [snapped] = snapCutEdges({ cuts: [cut(1150, 2850)], words, levels, thresholdDb: -37 });
    expect(snapped?.range).toEqual({ startMs: 1480, endMs: 2780 });
  });

  it('never comes closer than 120 ms to a word, even when the voice stops early', () => {
    const levels = levelsFrom(4000, [
      { startMs: 200, endMs: 700 },
      { startMs: 3000, endMs: 3600 },
    ]);
    const [snapped] = snapCutEdges({ cuts: [cut(1150, 2850)], words, levels, thresholdDb: -37 });
    expect(snapped?.range).toEqual({ startMs: 1120, endMs: 2880 });
  });

  it('leaves a cut whose snapped edges would leave under 200 ms', () => {
    const levels = levelsFrom(4000, [{ startMs: 200, endMs: 3600 }]);
    const before = cut(1150, 2850);
    const [snapped] = snapCutEdges({ cuts: [before], words, levels, thresholdDb: -37 });
    expect(snapped).toEqual(before);
  });

  it('never moves an edge into a removed word', () => {
    const three = [word(0, 'a', [0, 500]), word(1, 'b', [700, 1200]), word(2, 'c', [1800, 2400])];
    const levels = levelsFrom(3000, [{ startMs: 0, endMs: 2400 }]);
    const [snapped] = snapCutEdges({
      cuts: [cut(600, 1650)],
      words: three,
      levels,
      thresholdDb: -37,
    });
    expect(snapped?.range.startMs).toBeLessThanOrEqual(700);
    expect(snapped?.range.endMs).toBeGreaterThanOrEqual(1200);
  });
});

describe('tightenPauses', () => {
  it('shrinks a long pause inside kept speech to about 180 ms', () => {
    const words = [word(0, 'one', [0, 500]), word(1, 'two', [1300, 1800])];
    const levels = levelsFrom(2000, [
      { startMs: 0, endMs: 500 },
      { startMs: 1300, endMs: 1800 },
    ]);
    const cuts = tightenPauses({
      kept: [{ startMs: 0, endMs: 2000 }],
      words,
      levels,
      thresholdDb: -37,
    });
    expect(cuts).toEqual([
      { id: 'tighten-1', range: { startMs: 610, endMs: 1230 }, reason: 'dead-air' },
    ]);
  });

  it('stops short of a word whisper stretched over the pause, and skips short pauses', () => {
    const words = [word(0, 'one', [0, 900]), word(1, 'two', [1300, 1800])];
    const levels = levelsFrom(2000, [
      { startMs: 0, endMs: 500 },
      { startMs: 1300, endMs: 1800 },
    ]);
    const kept = [{ startMs: 0, endMs: 2000 }];
    const [only] = tightenPauses({ kept, words, levels, thresholdDb: -37 });
    expect(only?.range).toEqual({ startMs: 940, endMs: 1230 });
    const short = levelsFrom(2000, [
      { startMs: 0, endMs: 500 },
      { startMs: 700, endMs: 1800 },
    ]);
    expect(tightenPauses({ kept, words, levels: short, thresholdDb: -37 })).toEqual([]);
  });
});
