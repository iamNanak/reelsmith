import type { TimeRange, TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  findHiddenRestarts,
  longWordNotes,
  restartPieces,
  type HeardPart,
} from './hidden-restarts.js';
import type { VoiceLevels } from './voice-levels.js';

function levelsFrom(durationMs: number, voiced: readonly TimeRange[]): VoiceLevels {
  const db = new Float32Array(durationMs / 10).map((_, f) =>
    voiced.some((r) => f * 10 >= r.startMs && f * 10 < r.endMs) ? -20 : -60,
  );
  return { frameMs: 10, db };
}

function word(i: number, text: string, [startMs, endMs]: [number, number]): TranscriptWord {
  return { i, text, range: { startMs, endMs }, confidence: 0.9, filler: false };
}

function heard(startMs: number, endMs: number, text: string): HeardPart {
  return {
    range: { startMs, endMs },
    words: text.split(' ').map((t) => ({ text: t, filler: t === 'um' })),
  };
}

describe('restartPieces', () => {
  it('splits a kept range at pauses of 150 ms or more and drops single-part pieces', () => {
    const levels = levelsFrom(4000, [
      { startMs: 100, endMs: 900 },
      { startMs: 1100, endMs: 2000 },
      { startMs: 2500, endMs: 3500 },
    ]);
    const pieces = restartPieces({
      kept: [
        { startMs: 0, endMs: 2200 },
        { startMs: 2400, endMs: 3600 },
      ],
      levels,
      thresholdDb: -37,
    });
    expect(pieces).toEqual([
      {
        range: { startMs: 0, endMs: 2200 },
        parts: [
          { startMs: 0, endMs: 900 },
          { startMs: 1100, endMs: 2000 },
        ],
      },
    ]);
  });
});

describe('findHiddenRestarts', () => {
  // Whole-file whisper heard one clean sentence: "the one who doesn't feel it".
  const words = [
    word(0, 'Hi.', [0, 400]),
    word(1, 'the', [1200, 1350]),
    word(2, 'one', [1400, 1600]),
    word(3, 'who', [1650, 1800]),
    word(4, "doesn't", [2400, 2700]),
    word(5, 'feel', [2750, 3000]),
    word(6, 'it.', [3050, 3300]),
  ];

  it('cuts the false start when a part opens like an earlier one', () => {
    const { proposals, notes } = findHiddenRestarts({
      pieces: [
        [
          heard(0, 450, 'Hi.'),
          heard(1150, 1850, 'the one who'),
          heard(2000, 3400, 'the one who doesnt feel it'),
        ],
      ],
      words,
      durationMs: 4000,
    });
    expect(proposals).toEqual([{ range: { startMs: 550, endMs: 1880 }, reason: 'retake' }]);
    expect(notes[0]?.kind).toBe('restart');
    expect(notes[0]?.text).toContain('"the one who" | "the one who doesnt feel it"');
  });

  it('never cuts other lines said between two parts that open alike', () => {
    const { proposals, notes } = findHiddenRestarts({
      pieces: [
        [
          heard(1150, 1850, 'the one who'),
          heard(1900, 1980, 'and then'),
          heard(2000, 3400, 'the one who doesnt feel it'),
        ],
      ],
      words,
      durationMs: 4000,
    });
    expect(proposals).toEqual([]);
    expect(notes).toEqual([]);
  });

  it('only notes a restart whose edge falls inside a transcript word', () => {
    const { proposals, notes } = findHiddenRestarts({
      pieces: [[heard(1150, 1850, 'the one'), heard(1700, 3400, 'the one who doesnt feel it')]],
      words,
      durationMs: 4000,
    });
    expect(proposals).toEqual([]);
    expect(notes[0]?.text).toContain('cut it by hand');
  });

  it('ignores fillers in the opening and notes a restart split across a cut', () => {
    const { proposals, notes } = findHiddenRestarts({
      pieces: [
        [heard(1150, 1850, 'um the one'), heard(1900, 2000, 'x')],
        [heard(2400, 3400, 'the one who doesnt'), heard(3500, 3600, 'y')],
      ],
      words: [
        word(0, 'the', [1200, 1350]),
        word(1, 'one', [1400, 1600]),
        word(2, 'the', [2400, 2550]),
      ],
      durationMs: 4000,
    });
    expect(proposals).toEqual([]);
    expect(notes.map((n) => n.kind)).toEqual(['restart-across-pieces']);
  });
});

describe('longWordNotes', () => {
  it('flags words longer than 0.7 s', () => {
    const notes = longWordNotes([word(0, 'but', [0, 900]), word(1, 'yes', [1000, 1300])]);
    expect(notes.map((n) => n.atMs)).toEqual([0]);
    expect(notes[0]?.text).toContain('0.9 s');
  });

  it('leaves a word whisper stretched over a silent pause', () => {
    const stretched = [word(0, 'set.', [0, 900])];
    expect(longWordNotes(stretched, () => 80)).toEqual([]);
    expect(longWordNotes(stretched, () => 800)).toHaveLength(1);
  });
});
