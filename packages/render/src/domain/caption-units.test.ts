import type { TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { buildCaptionUnits } from './caption-units.js';

function word(i: number, text: string, timing: [number, number, boolean?]) {
  const [startMs, endMs, emphasis = false] = timing;
  const range = { startMs, endMs };
  return { i, text, emphasis, source: range, output: range } satisfies TimelineWord;
}

describe('buildCaptionUnits', () => {
  it('makes one unit per normal word, highlighted until the next one starts', () => {
    const units = buildCaptionUnits([word(0, 'Nobody', [0, 350]), word(1, 'tells', [400, 650])]);
    expect(units).toEqual([
      { words: [0], text: 'Nobody', emphasis: false, startMs: 0, endMs: 350, highlightEndMs: 400 },
      { words: [1], text: 'tells', emphasis: false, startMs: 400, endMs: 650, highlightEndMs: 650 },
    ]);
  });

  it('merges a word shorter than 120 ms into the next word', () => {
    const units = buildCaptionUnits([
      word(5, 'running', [0, 350]),
      word(6, 'a', [380, 450]),
      word(7, 'store.', [500, 900]),
    ]);
    expect(units.map((u) => u.text)).toEqual(['running', 'a store.']);
    expect(units[1]).toMatchObject({ words: [6, 7], startMs: 380, endMs: 900 });
  });

  it('merges a short last word back into the previous unit', () => {
    const units = buildCaptionUnits([word(0, 'thank', [0, 300]), word(1, 'you', [320, 400])]);
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ words: [0, 1], text: 'thank you', endMs: 400 });
  });

  it('keeps a short word alone when pauses surround it', () => {
    const units = buildCaptionUnits([
      word(0, 'so', [0, 300]),
      word(1, 'I', [800, 880]),
      word(2, 'went', [1400, 1700]),
    ]);
    expect(units.map((u) => u.text)).toEqual(['so', 'I', 'went']);
  });

  it('ends the highlight at the spoken end when a pause of 400 ms or more follows', () => {
    const units = buildCaptionUnits([word(0, 'store.', [0, 400]), word(1, 'your', [800, 1000])]);
    expect(units[0]?.highlightEndMs).toBe(400);
  });

  it('marks a unit emphasised when any of its words is', () => {
    const units = buildCaptionUnits([word(0, 'a', [0, 60]), word(1, 'deal', [80, 400, true])]);
    expect(units[0]?.emphasis).toBe(true);
  });

  it('returns no units when no words are kept', () => {
    expect(buildCaptionUnits([])).toEqual([]);
  });

  it('folds a word joined by a dictionary rule into its span, with no extra text', () => {
    const joined = { ...word(2, '-printed', [600, 900]), joinedTo: 1 };
    const units = buildCaptionUnits([
      word(0, 'a', [0, 300]),
      word(1, '3D-printed', [320, 580]),
      joined,
      word(3, 'case.', [950, 1300]),
    ]);
    expect(units.map((u) => u.text)).toEqual(['a', '3D-printed', 'case.']);
    expect(units[1]).toMatchObject({ words: [1, 2], startMs: 320, endMs: 900 });
  });

  it('keeps a replaced span on one unit even across a pause that would break the page', () => {
    const units = buildCaptionUnits([
      word(4, 'Wiki Club.', [0, 300]),
      { ...word(5, 'club.', [900, 1200]), joinedTo: 4 },
      word(6, 'Next', [1250, 1600]),
    ]);
    expect(units[0]).toMatchObject({ words: [4, 5], text: 'Wiki Club.', endMs: 1200 });
    expect(units[0]?.highlightEndMs).toBe(1250);
  });

  it('shows a joined word on its own when its span start is missing', () => {
    const units = buildCaptionUnits([{ ...word(5, 'club', [0, 300]), joinedTo: 4 }]);
    expect(units).toEqual([expect.objectContaining({ words: [5], text: 'club' })]);
  });

  describe('translation boundaries', () => {
    it('does not join a short word across a segment boundary', () => {
      const words = [word(0, 'thank', [0, 300]), word(1, 'you', [320, 400])];
      expect(buildCaptionUnits(words, [1])).toHaveLength(2);
      expect(buildCaptionUnits(words)).toHaveLength(1);
    });

    it('lets a short word join backward when its next word is across the boundary', () => {
      const words = [
        word(0, 'so', [0, 300]),
        word(1, 'I', [320, 400]),
        word(2, 'went', [420, 700]),
      ];
      expect(buildCaptionUnits(words, [2]).map((u) => u.words)).toEqual([[0, 1], [2]]);
    });

    it('moves a boundary inside a replace span to the end of the span', () => {
      const words = [
        word(0, 'we', [0, 300]),
        word(1, '3D-printed', [320, 900]),
        { ...word(2, 'it', [900, 950]), joinedTo: 1 },
        word(3, 'fast', [960, 1300]),
      ];
      const units = buildCaptionUnits(words, [2]);
      expect(units.map((u) => u.words)).toEqual([[0], [1, 2], [3]]);
    });

    it('is the same as no boundaries when none is given or none is crossed', () => {
      const words = [word(0, 'a', [0, 80]), word(1, 'b', [100, 400]), word(2, 'c', [420, 700])];
      expect(buildCaptionUnits(words, [])).toEqual(buildCaptionUnits(words));
      expect(buildCaptionUnits(words, [50])).toEqual(buildCaptionUnits(words));
    });
  });
});
