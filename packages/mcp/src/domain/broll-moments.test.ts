import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { findBrollMoments } from './broll-moments.js';

/** One word every 500 ms from `fromMs`. */
function spoken(text: string, fromMs = 0): TranscriptWord[] {
  return text.split(' ').map((word, i) => ({
    i,
    text: word,
    range: { startMs: fromMs + i * 500, endMs: fromMs + i * 500 + 450 },
    confidence: 0.9,
    filler: false,
  }));
}

const SCRIPT = spoken(
  'Big news today. The film opened across China last week. Nobody expected it. Critics say the big screen is brutal. Every lens that changes matters. That thing is real. A permit proves nothing.',
);

describe('findBrollMoments', () => {
  it('finds names and concrete things, with their words as the search', () => {
    const moments = findBrollMoments(SCRIPT, { max: 6 });
    expect(moments.map((m) => m.query)).toEqual(['China', 'big screen', 'permit']);
    expect(moments[0]).toMatchObject({ reason: 'a name', startWord: 7 });
    expect(moments[1]?.text).toBe('big screen is brutal');
  });

  it('never covers the hook: nothing in the first 2 s', () => {
    const early = spoken('Tokyo is huge. The city never sleeps at all here. The tower glows.');
    const moments = findBrollMoments(early, { max: 6 });
    expect(moments.every((m) => (early[m.startWord]?.range.startMs ?? 0) >= 2_200)).toBe(true);
    expect(moments.map((m) => m.query)).not.toContain('Tokyo');
  });

  it('keeps pictures at least 4 s apart and stops at max, best first', () => {
    const moments = findBrollMoments(SCRIPT, { max: 2 });
    expect(moments.map((m) => m.query)).toEqual(['China', 'big screen']);
    const starts = findBrollMoments(SCRIPT, { max: 6 }).map(
      (m) => SCRIPT[m.startWord]?.range.startMs ?? 0,
    );
    for (let i = 1; i < starts.length; i += 1)
      expect((starts[i] ?? 0) - (starts[i - 1] ?? 0)).toBeGreaterThanOrEqual(4_000);
  });

  it('skips words already used by other visuals or cut', () => {
    const moments = findBrollMoments(SCRIPT, { max: 6, avoid: [{ startWord: 5, endWord: 9 }] });
    expect(moments.map((m) => m.query)).not.toContain('China');
  });

  it('fixes misheard names in the search with the caption dictionary', () => {
    const words = spoken('Okay so listen. It is called San Xing Dwe, a film.');
    const moments = findBrollMoments(words, {
      max: 3,
      replace: [{ from: 'San Xing Dwe', to: 'Sanxingdui' }],
    });
    expect(moments[0]).toMatchObject({ query: 'Sanxingdui', reason: 'a name' });
  });

  it('leaves out abstract words, verbs after a noun, and describing words', () => {
    const words = spoken('Hello there friends. This is an AI-generated cast. That thing works.');
    const queries = findBrollMoments(words, { max: 6 }).map((m) => m.query);
    expect(queries).not.toContain('AI-generated');
    expect(queries).not.toContain('thing');
    expect(findBrollMoments(SCRIPT, { max: 6 }).map((m) => m.query)).not.toContain('permit proves');
  });

  it('searches a name without its possessive, once, and skips two-letter acronyms', () => {
    const words = spoken(
      "Okay so listen to this. Acme shipped it. Then AI took over. Months later Acme's team grew.",
    );
    const queries = findBrollMoments(words, { max: 6 }).map((m) => m.query);
    expect(queries).toEqual(['Acme']);
  });

  it('finds nothing in a clip with nothing to show', () => {
    expect(findBrollMoments(spoken('So yeah, it is what it is, you know.'), { max: 5 })).toEqual(
      [],
    );
  });
});
