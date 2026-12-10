import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { findBestTakes, sentencesOf } from './best-takes.js';

interface Line {
  readonly text: string;
  readonly atMs: number;
  /** Words given as "~um" are fillers; "!" ends a word with confidence 0.2. */
  readonly gapMs?: number;
}

/** Each line's words 300 ms long with 50 ms gaps; a line starts at `atMs`. */
function transcript(lines: readonly Line[]): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const line of lines) {
    let t = line.atMs;
    for (const raw of line.text.split(' ')) {
      const filler = raw.startsWith('~');
      const unclear = raw.endsWith('!');
      const text = raw.replace(/^~/, '').replace(/!$/, '');
      out.push({
        i: out.length,
        text,
        range: { startMs: t, endMs: t + 300 },
        confidence: unclear ? 0.2 : 0.9,
        filler,
      });
      t += 300 + (line.gapMs ?? 50);
    }
  }
  return out;
}

describe('sentencesOf', () => {
  it('splits at sentence punctuation and at long pauses', () => {
    const words = transcript([
      { text: 'One two. Three four', atMs: 0 },
      { text: 'five six', atMs: 3000 },
    ]);
    expect(sentencesOf(words).map((s) => s.tokens)).toEqual([
      ['one', 'two'],
      ['three', 'four'],
      ['five', 'six'],
    ]);
  });
});

describe('findBestTakes', () => {
  it('keeps the later fluent take of a sentence said again later in the clip', () => {
    const words = transcript([
      { text: 'Today I want to ~um show you three tricks.', atMs: 0 },
      { text: 'This is the middle part.', atMs: 4000 },
      { text: 'Today I want to show you three tricks.', atMs: 8000 },
    ]);
    const [group, ...rest] = findBestTakes(words);
    expect(rest).toEqual([]);
    expect(group?.attempts.map((a) => [a.fromIndex, a.toIndex])).toEqual([
      [0, 8],
      [14, 21],
    ]);
    expect(group?.keep).toBe(1);
    expect(group?.attempts[0]?.flaws).toEqual(['1 filler']);
    expect(group?.reason).toMatch(/Kept the last of 2 takes .*fluent/);
  });

  it('groups a partial first attempt with the full one and calls it incomplete', () => {
    const words = transcript([
      { text: 'Today I want to.', atMs: 0 },
      { text: 'Today I want to show you three tricks.', atMs: 3000 },
    ]);
    const [group] = findBestTakes(words);
    expect(group?.keep).toBe(1);
    expect(group?.attempts[0]?.flaws).toEqual(['incomplete (4 of 8 words)']);
  });

  it('keeps an earlier take when every later one is clearly worse, and says why', () => {
    const words = transcript([
      { text: 'Today I want to show you three tricks.', atMs: 0 },
      { text: 'Today I ~um want to ~uh show you show you three! tricks.', atMs: 5000 },
    ]);
    const [group] = findBestTakes(words);
    expect(group?.keep).toBe(0);
    expect(group?.reason).toMatch(/Kept take 1 of 2 .*later takes are worse \(5\.0 s: 2 fillers/);
  });

  it('prefers the later take when both are equally fluent', () => {
    const words = transcript([
      { text: 'Three tricks for better sleep.', atMs: 0 },
      { text: 'Three tricks for better sleep.', atMs: 4000 },
    ]);
    expect(findBestTakes(words)[0]?.keep).toBe(1);
  });

  it('leaves different sentences that only share a short opening alone', () => {
    const words = transcript([
      { text: 'You need to sleep more.', atMs: 0 },
      { text: 'You need to eat less sugar.', atMs: 4000 },
    ]);
    expect(findBestTakes(words)).toEqual([]);
  });

  it('finds a retry whisper ran into the sentence before it, after a comma and "and"', () => {
    const words = transcript([
      { text: 'A film just opened across China.', atMs: 0 },
      { text: 'It is called Dune, made by a big studio, and a film just opened', atMs: 3000 },
      { text: 'across China, with no actors on set.', atMs: 7900 },
    ]);
    const [group, ...rest] = findBestTakes(words);
    expect(rest).toEqual([]);
    expect(group?.attempts.map((a) => [a.fromIndex, a.toIndex])).toEqual([
      [0, 5],
      [15, 26],
    ]);
    expect(group?.keep).toBe(1);
  });

  it('keeps a clause after a comma without "and" inside its sentence', () => {
    const words = transcript([
      { text: 'A film just opened across China.', atMs: 0 },
      { text: 'Last week, a film just opened across China with no actors.', atMs: 3000 },
    ]);
    expect(findBestTakes(words)).toEqual([]);
  });

  it('ignores two-word sentences', () => {
    const words = transcript([
      { text: 'Thank you.', atMs: 0 },
      { text: 'Thank you.', atMs: 2000 },
    ]);
    expect(findBestTakes(words)).toEqual([]);
  });
});
