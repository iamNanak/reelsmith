import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { checkSlotAnchors, type AnchoredEntry } from './slot-anchors.js';

const { timeline, analysis } = billboardExample();
const context = { timeline, wordCount: analysis.transcript.words.length };

function entry(id: string, words: [number, number], index = 0): AnchoredEntry {
  return {
    id,
    anchor: { startWord: words[0], endWord: words[1] },
    path: `style.slots.featured[${String(index)}]`,
  };
}

function codes(entries: AnchoredEntry[]): string[] {
  return checkSlotAnchors(entries, context).map((issue) => `${issue.severity}:${issue.code}`);
}

describe('checkSlotAnchors (docs/examples billboard data)', () => {
  it('accepts the example featured words', () => {
    expect(codes([entry('f-nobody', [0, 0]), entry('f-store', [7, 7], 1)])).toEqual([]);
  });

  it('rejects a featured word that was cut out (word 8 "Um," is inside cut-um)', () => {
    const issues = checkSlotAnchors([entry('f-um', [8, 8], 2)], context);
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'FEATURED_WORD_CUT',
        path: 'style.slots.featured[2].anchor',
      }),
    ]);
  });

  it('warns when an anchor spans a cut but some words are kept', () => {
    expect(codes([entry('f-span', [7, 9])])).toEqual(['warning:FEATURED_SPANS_CUT']);
  });

  it('rejects word indexes past the transcript and reversed anchors', () => {
    expect(codes([entry('f-x', [20, 20])])).toEqual(['error:SLOT_ANCHOR_UNKNOWN_WORD']);
    expect(codes([entry('f-y', [5, 3])])).toEqual(['error:SLOT_ANCHOR_INVALID']);
  });

  it('rejects overlapping anchors on the later entry', () => {
    const issues = checkSlotAnchors([entry('a', [1, 3]), entry('b', [3, 4], 1)], context);
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'SLOT_ANCHORS_OVERLAP',
        path: 'style.slots.featured[1].anchor',
      }),
    ]);
  });

  it('rejects duplicate ids', () => {
    const issues = checkSlotAnchors([entry('a', [1, 1]), entry('a', [4, 4], 1)], context);
    expect(issues).toEqual([
      expect.objectContaining({ code: 'SLOT_ID_DUPLICATE', path: 'style.slots.featured[1].id' }),
    ]);
  });

  it('fails every entry as cut when no words are kept', () => {
    const empty = { timeline: { ...timeline, words: [] }, wordCount: context.wordCount };
    const issues = checkSlotAnchors([entry('a', [0, 0]), entry('b', [7, 7], 1)], empty);
    expect(issues.map((issue) => issue.code)).toEqual(['FEATURED_WORD_CUT', 'FEATURED_WORD_CUT']);
  });
});
