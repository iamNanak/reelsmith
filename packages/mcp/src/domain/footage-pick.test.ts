import { describe, expect, it } from 'vitest';
import {
  beatPieces,
  createShotPicker,
  inPointMs,
  pieceMaxMs,
  type PoolShot,
} from './footage-pick.js';

/** Words of `ms` each, back to back. */
const words = (count: number, ms: number) =>
  Array.from({ length: count }, (_, i) => ({ startMs: i * ms, endMs: (i + 1) * ms }));

const shot = (id: string, more: Partial<PoolShot> = {}): PoolShot => ({
  id,
  path: '/f/a.mp4',
  startMs: 0,
  endMs: 4000,
  tags: [],
  title: false,
  ...more,
});

describe('beatPieces', () => {
  it('cuts a long beat into 1.5–3 s pieces at word edges', () => {
    const pieces = beatPieces(words(20, 400), { startWord: 0, endWord: 19 });
    expect(pieces.map((p) => [p.startWord, p.endWord, p.lengthMs])).toEqual([
      [0, 6, 2800],
      [7, 13, 2800],
      [14, 19, 2400],
    ]);
  });

  it('keeps a short beat whole and joins a short tail to the piece before', () => {
    expect(beatPieces(words(3, 400), { startWord: 0, endWord: 2 })).toEqual([
      { startWord: 0, endWord: 2, lengthMs: 1200 },
    ]);
    const tail = beatPieces(words(9, 400), { startWord: 0, endWord: 8 });
    expect(tail).toEqual([{ startWord: 0, endWord: 8, lengthMs: 3600 }]);
  });
});

describe('pieceMaxMs', () => {
  it('sizes pieces to what most shots hold, within 1.5–3 s', () => {
    const lengths = [1800, 2100, 2300, 4000, 9000].map((ms) => ({ startMs: 0, endMs: ms }));
    expect(pieceMaxMs(lengths)).toBe(2060);
    expect(pieceMaxMs([{ startMs: 0, endMs: 1000 }])).toBe(1500);
    expect(pieceMaxMs([{ startMs: 0, endMs: 9000 }])).toBe(3000);
    expect(pieceMaxMs([])).toBe(3000);
  });

  it('cuts a beat into shorter pieces when the shots are short', () => {
    const pieces = beatPieces(words(10, 400), { startWord: 0, endWord: 9, maxMs: 2000 });
    expect(pieces.map((p) => p.lengthMs)).toEqual([2000, 2000]);
  });
});

describe('inPointMs', () => {
  it('centres the piece in the shot, away from both cuts', () => {
    expect(inPointMs({ startMs: 1000, endMs: 5000 }, 2000)).toBe(2000);
    expect(inPointMs({ startMs: 1000, endMs: 2500 }, 2000)).toBe(1000);
  });
});

describe('createShotPicker', () => {
  it('hands out every shot once and never again in the reel', () => {
    const picker = createShotPicker([shot('a'), shot('b'), shot('c')]);
    const got = Array.from({ length: 4 }, () => picker.pick({ text: 'x', lengthMs: 2000 })?.id);
    expect(got.slice(0, 3).sort()).toEqual(['a', 'b', 'c']);
    expect(got[3]).toBeUndefined();
  });

  it('never picks a soft shot or one the piece would run past', () => {
    const pool = [shot('soft', { soft: true }), shot('tight', { endMs: 2100 })];
    expect(createShotPicker(pool).pick({ text: '', lengthMs: 2000 })).toBeUndefined();
  });

  it('prefers shots whose tags name the line, and skips shots the plan already shows', () => {
    const pool = [shot('a'), shot('b', { tags: ['trailer'] }), shot('c', { tags: ['trailer'] })];
    const picker = createShotPicker(pool, ['b']);
    expect(picker.pick({ text: 'the new trailers', lengthMs: 2000 })?.id).toBe('c');
  });

  it('uses a title card only on a line that names its file', () => {
    const pool = [shot('t', { title: true, tags: ['dune'] })];
    expect(createShotPicker(pool).pick({ text: 'the film', lengthMs: 2000 })).toBeUndefined();
    expect(createShotPicker(pool).pick({ text: 'Dune is out', lengthMs: 2000 })?.id).toBe('t');
  });

  it('picks a shot long enough for the piece, and alternates files', () => {
    const pool = [
      shot('short', { endMs: 2000 }),
      shot('a2', { startMs: 5000, endMs: 9000 }),
      shot('b1', { path: '/f/b.mp4' }),
    ];
    const picker = createShotPicker(pool);
    expect(picker.pick({ text: '', lengthMs: 2800 })?.id).toBe('b1');
    expect(picker.pick({ text: '', lengthMs: 2800 })?.id).toBe('a2');
    expect(picker.pick({ text: '', lengthMs: 1500 })?.id).toBe('short');
  });
});
