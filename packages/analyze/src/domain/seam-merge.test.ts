import { describe, expect, it } from 'vitest';
import type { ChunkWindow } from './chunks.js';
import { mergeChunkWords, type ChunkWords } from './seam-merge.js';
import type { RawWord } from './tokens-to-words.js';

const w = (text: string, startMs: number, endMs = startMs + 250): RawWord => ({
  text,
  startMs,
  endMs,
  confidence: 0.9,
});
const a: ChunkWindow = { index: 0, startMs: 0, endMs: 10_000 };
const b: ChunkWindow = { index: 1, startMs: 8_000, endMs: 20_000 };
const texts = (words: readonly RawWord[]) => words.map((word) => word.text);
const merge = (left: RawWord[], right: RawWord[]) =>
  mergeChunkWords([
    { window: a, words: left },
    { window: b, words: right },
  ]);

// The seam is at 9 000 ms, the middle of the 8–10 s overlap.
describe('mergeChunkWords at a seam', () => {
  it('keeps a word both chunks heard once, when each puts it on its own side', () => {
    const merged = merge(
      [w(' so', 8_400), w(' the', 8_700), w(' seam', 8_800, 9_150)],
      [w(' so', 8_420), w(' the', 8_720), w(' seam', 8_900, 9_300), w(' word', 9_400)],
    );
    expect(texts(merged)).toEqual([' so', ' the', ' seam', ' word']);
  });

  it('loses no word when each chunk puts it on the other side', () => {
    const merged = merge(
      [w(' so', 8_400), w(' seam', 8_950, 9_250)],
      [w(' so', 8_380), w(' seam', 8_700, 9_000), w(' word', 9_400)],
    );
    expect(texts(merged)).toEqual([' so', ' seam', ' word']);
  });

  it('keeps words only one chunk heard on either side of the anchor', () => {
    const merged = merge(
      [w(' early', 8_100), w(' so', 8_500), w(' late', 9_700)],
      [w(' so', 8_520), w(' after', 9_200), w(' next', 9_800)],
    );
    expect(texts(merged)).toEqual([' early', ' so', ' after', ' next']);
  });

  it('joins at the seam time when the chunks heard different words there', () => {
    const merged = merge(
      [w(' its', 8_850, 9_050), w(' gone', 9_500)],
      [w(' is', 8_900, 9_100), w(' done', 9_600)],
    );
    expect(texts(merged)).toEqual([' its', ' done']);
  });

  it('joins silence at the seam without losing either side', () => {
    const merged = merge([w(' before', 7_000)], [w(' after', 11_000)]);
    expect(texts(merged)).toEqual([' before', ' after']);
  });

  it('never pairs the same word said twice far apart', () => {
    const merged = merge([w(' yes', 8_100), w(' yes', 8_600)], [w(' yes', 8_620), w(' no', 9_500)]);
    expect(texts(merged)).toEqual([' yes', ' yes', ' no']);
  });

  it('keeps time order across three chunks', () => {
    const c: ChunkWindow = { index: 2, startMs: 18_000, endMs: 30_000 };
    const chunks: ChunkWords[] = [
      { window: a, words: [w(' one', 1_000), w(' two', 9_000)] },
      { window: b, words: [w(' two', 9_010), w(' three', 15_000), w(' four', 18_900)] },
      { window: c, words: [w(' four', 18_880), w(' five', 25_000)] },
    ];
    const merged = mergeChunkWords(chunks);
    expect(texts(merged)).toEqual([' one', ' two', ' three', ' four', ' five']);
    const starts = merged.map((word) => word.startMs);
    expect(starts).toEqual([...starts].sort((x, y) => x - y));
  });
});

describe('mergeChunkWords with lost chunk edges', () => {
  /** Measured on a real source: whisper and VAD drop up to 5 s at a chunk's end. */
  it('takes the words one chunk lost near its end from the other (10 s overlap)', () => {
    const truth = Array.from({ length: 60 }, (_, i) => w(` v${String(i)}`, 575_000 + i * 500));
    const left: ChunkWindow = { index: 0, startMs: 0, endMs: 600_000 };
    const right: ChunkWindow = { index: 1, startMs: 590_000, endMs: 1_190_000 };
    const merged = mergeChunkWords([
      { window: left, words: truth.filter((x) => x.endMs <= 594_000) },
      { window: right, words: truth.filter((x) => x.startMs >= 590_000).map((x) => ({ ...x })) },
    ]);
    expect(texts(merged)).toEqual(texts(truth));
  });
});

describe('mergeChunkWords over a long transcript', () => {
  /** One word every 310 ms for 25 minutes, re-heard by each 10-minute chunk with jitter. */
  it('rebuilds every word exactly once across every seam', () => {
    const truth = Array.from({ length: 4_800 }, (_, i) => w(` w${String(i)}`, 100 + i * 310));
    const windows: ChunkWindow[] = [
      { index: 0, startMs: 0, endMs: 600_000 },
      { index: 1, startMs: 598_000, endMs: 1_198_000 },
      { index: 2, startMs: 1_196_000, endMs: 1_500_000 },
    ];
    const chunks = windows.map((window) => ({
      window,
      words: truth
        .filter((word) => word.startMs >= window.startMs && word.endMs <= window.endMs)
        .map((word, i) => ({ ...word, startMs: word.startMs + (i % 3) * 40 - 40 })),
    }));
    const merged = mergeChunkWords(chunks);
    expect(texts(merged)).toEqual(texts(truth));
  });
});
