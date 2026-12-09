import { describe, expect, it } from 'vitest';
import { buildCaptionPages, buildCaptionPagesWith } from './caption-pages.js';
import type { CaptionUnit } from './caption-units.js';

function unit(text: string, timing: [number, number]): CaptionUnit {
  const [startMs, endMs] = timing;
  return { words: [startMs], text, emphasis: false, startMs, endMs, highlightEndMs: endMs };
}

/** Back-to-back units 300 ms long with 20 ms gaps (no pauses). */
function flowing(texts: readonly string[]): CaptionUnit[] {
  return texts.map((text, index) => unit(text, [index * 320, index * 320 + 300]));
}

function lineTexts(pages: ReturnType<typeof buildCaptionPages>): string[][] {
  return pages.map((page) => page.lines.map((line) => line.map((u) => u.text).join(' ')));
}

describe('buildCaptionPages', () => {
  it('fills a line up to 18 graphemes, then a second line, then a new page', () => {
    const pages = buildCaptionPages(
      flowing(['Nobody', 'tells', 'you', 'this', 'about', 'running', 'a', 'small', 'shop']),
    );
    expect(lineTexts(pages)).toEqual([
      ['Nobody tells you', 'this about running'],
      ['a small shop'],
    ]);
  });

  it('counts graphemes, not code points, for Devanagari', () => {
    // "क्षत्रिय" is 8 code points but 3 graphemes: four words plus spaces are 15 graphemes (35 code points).
    const words = Array.from({ length: 6 }, () => 'क्षत्रिय');
    const pages = buildCaptionPages(flowing(words));
    expect(pages[0]?.lines).toHaveLength(2);
    expect(pages[0]?.lines[0]).toHaveLength(4);
  });

  it('starts a new page after a sentence end', () => {
    const pages = buildCaptionPages(
      flowing(['a', 'store.', 'Your', 'first', 'year?', 'Wow!', 'ok']),
    );
    expect(lineTexts(pages)).toEqual([['a store.'], ['Your first year?'], ['Wow!'], ['ok']]);
  });

  it('treats the Devanagari danda as a sentence end', () => {
    expect(buildCaptionPages(flowing(['हाँ।', 'ठीक']))).toHaveLength(2);
  });

  it('starts a new page after a pause of 400 ms or more', () => {
    const pages = buildCaptionPages([unit('so', [0, 300]), unit('then', [700, 900])]);
    expect(lineTexts(pages)).toEqual([['so'], ['then']]);
  });

  it('keeps going on a 399 ms gap', () => {
    const pages = buildCaptionPages([unit('so', [0, 300]), unit('then', [699, 900])]);
    expect(lineTexts(pages)).toEqual([['so then']]);
  });

  it('gives an over-long word its own line (layout splits it later)', () => {
    const pages = buildCaptionPages(flowing(['the', 'supercalifragilisticexpialidocious', 'one']));
    expect(lineTexts(pages)).toEqual([['the', 'supercalifragilisticexpialidocious'], ['one']]);
  });

  it('starts a new line when the next unit would make the line too wide', () => {
    // A width check that allows at most 2 units on a line, though 18 graphemes would fit more.
    const pages = buildCaptionPages(flowing(['a', 'b', 'c', 'd', 'e']), (line) => line.length <= 2);
    expect(lineTexts(pages)).toEqual([['a b', 'c d'], ['e']]);
  });

  it('still gives a single unit its own line, whatever the width check says', () => {
    const pages = buildCaptionPages(flowing(['wide', 'wider']), () => false);
    expect(lineTexts(pages)).toEqual([['wide', 'wider']]);
  });

  it('times a page from its first unit to its last highlight end', () => {
    const units = flowing(['Nobody', 'tells', 'you']);
    const page = buildCaptionPages(units)[0];
    expect(page).toMatchObject({ startMs: 0, endMs: 940 });
  });

  it('makes no pages from no units', () => {
    expect(buildCaptionPages([])).toEqual([]);
  });

  describe('line rule', () => {
    const WORDS = ['one', 'two', 'three', 'four', 'five'];

    it('word rule puts one unit per page', () => {
      const units = flowing(WORDS);
      const pages = buildCaptionPages(units, undefined, { kind: 'word' });
      expect(pages).toHaveLength(5);
      pages.forEach((page, index) => {
        const u = units[index];
        expect(page.lines).toEqual([[u]]);
        expect(page.startMs).toBe(u?.startMs);
        expect(page.endMs).toBe(u?.highlightEndMs);
      });
    });

    it('one-line rule never makes a second line', () => {
      const words = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'];
      const pages = buildCaptionPages(flowing(words), undefined, {
        kind: 'lines',
        max: 1,
        chars: 18,
      });
      expect(pages.length).toBeGreaterThan(1);
      for (const page of pages) expect(page.lines).toHaveLength(1);
    });

    it('chars caps the line', () => {
      const pages = buildCaptionPages(flowing(['hello', 'world']), undefined, {
        kind: 'lines',
        max: 2,
        chars: 8,
      });
      expect(lineTexts(pages)).toEqual([['hello', 'world']]);
    });

    it.each([
      { kind: 'word' } as const,
      { kind: 'lines', max: 1, chars: 18 } as const,
      { kind: 'lines', max: 2, chars: 18 } as const,
    ])('pause and sentence breaks still end a page (%j)', (rule) => {
      const paused = buildCaptionPages(
        [unit('so', [0, 300]), unit('then', [700, 900])],
        undefined,
        rule,
      );
      expect(paused).toHaveLength(2);
      const sentence = buildCaptionPages(flowing(['done.', 'next']), undefined, rule);
      expect(sentence).toHaveLength(2);
    });
  });

  describe('translation segments', () => {
    /** Unit k covers transcript word k, so segments can name them. */
    function numbered(texts: readonly string[]): CaptionUnit[] {
      return flowing(texts).map((u, index) => ({ ...u, words: [index] }));
    }
    const words = ['Nobody', 'tells', 'you', 'this', 'about', 'running', 'a', 'small', 'shop'];

    it('starts a new page at a segment boundary in the middle of a line (B8)', () => {
      const pages = buildCaptionPagesWith(numbered(words.slice(0, 4)), {
        translation: [
          { startWord: 0, endWord: 1, text: 'Pehle' },
          { startWord: 2, endWord: 3, text: 'Baad' },
        ],
      });
      expect(lineTexts(pages)).toEqual([['Nobody tells'], ['you this']]);
      expect(pages.map((p) => p.translation)).toEqual([
        { text: 'Pehle', segment: 0 },
        { text: 'Baad', segment: 1 },
      ]);
    });

    it('repeats the translation on every page of a long segment (B9)', () => {
      const pages = buildCaptionPagesWith(numbered(words), {
        translation: [{ startWord: 0, endWord: 8, text: 'Whole' }],
      });
      expect(pages).toHaveLength(2);
      expect(pages.map((p) => p.translation)).toEqual([
        { text: 'Whole', segment: 0 },
        { text: 'Whole', segment: 0 },
      ]);
    });

    it('keeps the translation constant across word pages (B10)', () => {
      const pages = buildCaptionPagesWith(numbered(words.slice(0, 3)), {
        rule: { kind: 'word' },
        translation: [{ startWord: 0, endWord: 2, text: 'Same' }],
      });
      expect(pages).toHaveLength(3);
      expect(new Set(pages.map((p) => p.translation?.text))).toEqual(new Set(['Same']));
    });

    it('gives pages of words in no segment no translation and sorts segments (B5)', () => {
      const pages = buildCaptionPagesWith(numbered(words.slice(0, 4)), {
        translation: [
          { startWord: 3, endWord: 3, text: 'Last' },
          { startWord: 0, endWord: 0, text: 'First' },
        ],
      });
      expect(lineTexts(pages)).toEqual([['Nobody'], ['tells you'], ['this']]);
      expect(pages.map((p) => p.translation)).toEqual([
        { text: 'First', segment: 0 },
        undefined,
        { text: 'Last', segment: 1 },
      ]);
      expect(pages[1]).not.toHaveProperty('translation');
    });

    it('builds the very same pages, with no translation key, without segments', () => {
      const units = numbered(words);
      expect(buildCaptionPagesWith(units, { translation: [] })).toEqual(buildCaptionPages(units));
      expect(buildCaptionPages(units).every((p) => !('translation' in p))).toBe(true);
    });

    it('breaks after a replace span when a boundary falls inside it', () => {
      const span: CaptionUnit = { ...unit('3D-printed', [0, 300]), words: [1, 2] };
      const after: CaptionUnit = { ...unit('fast', [320, 600]), words: [3] };
      const pages = buildCaptionPagesWith([span, after], {
        translation: [
          { startWord: 0, endWord: 1, text: 'Pehle' },
          { startWord: 2, endWord: 3, text: 'Baad' },
        ],
      });
      expect(pages.map((p) => p.translation?.segment)).toEqual([0, 1]);
    });
  });
});
