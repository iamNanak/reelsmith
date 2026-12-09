import { describe, expect, it } from 'vitest';
import type { TextMeasurer } from '../ports/text-measurer.port.js';
import type { CaptionPage } from './caption-pages.js';
import { captionLineFits, layoutCaptionPage, type CaptionLayoutOptions } from './caption-layout.js';
import type { CaptionUnit } from './caption-units.js';
import { graphemeCount } from './scripts.js';

/** Fake: every grapheme (space included) is 0.5 × font size wide. */
const halfEm: TextMeasurer = {
  measure: (text, fontPx) => graphemeCount(text) * fontPx * 0.5,
  fontMetrics: (fontPx) => ({ ascent: fontPx, capHeight: 0.7 * fontPx, descent: 0.2 * fontPx }),
};

const OPTIONS: CaptionLayoutOptions = { maxWidth: 820, fontPx: 96, minFontPx: 77 };

function unit(text: string, word: number): CaptionUnit {
  return { words: [word], text, emphasis: false, startMs: 0, endMs: 1, highlightEndMs: 1 };
}

function page(lines: string[][]): CaptionPage {
  let word = 0;
  const units = lines.map((line) => line.map((text) => unit(text, word++)));
  return { lines: units, startMs: 0, endMs: 1 };
}

describe('layoutCaptionPage', () => {
  it('keeps the style size when every line fits, centred in the box', () => {
    const layout = layoutCaptionPage(page([['Nobody', 'tells']]), halfEm, OPTIONS);
    expect(layout.fontPx).toBe(96);
    expect(layout.issues).toEqual([]);
    const line = layout.lines[0];
    // "Nobody tells" = 12 graphemes × 48 px = 576 px; centred in 820 → x = 122.
    expect(line?.width).toBe(576);
    expect(line?.pieces.map((p) => [p.text, p.x, p.width])).toEqual([
      ['Nobody', 122, 288],
      ['tells', 122 + 288 + 48, 240],
    ]);
  });

  it('shrinks the whole page so the widest line fits', () => {
    // 18 graphemes at 96 px = 864 px > 820 → 91 px (18 × 45.5 = 819).
    const layout = layoutCaptionPage(page([['abcdefgh', 'ijklmnopq']]), halfEm, OPTIONS);
    expect(layout.fontPx).toBe(91);
    expect(layout.lines[0]?.width).toBeLessThanOrEqual(820);
    expect(layout.issues).toEqual([]);
  });

  it('never goes below the 77 px floor; splits a too-long word at grapheme boundaries', () => {
    const long = 'supercalifragilisticexpialidocious'; // 34 graphemes × 38.5 px = 1309 px; 21 fit in 820
    const layout = layoutCaptionPage(page([['the', long]]), halfEm, OPTIONS);
    expect(layout.fontPx).toBe(77);
    const texts = layout.lines.map((line) => line.pieces.map((p) => p.text));
    expect(texts).toEqual([['the'], ['supercalifragilistice'], ['xpialidocious']]);
    expect(layout.lines.every((line) => line.width <= 820)).toBe(true);
    expect(layout.issues).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'CAPTION_WORD_SPLIT' }),
    ]);
  });

  it('moves whole words to a new line without CAPTION_WORD_SPLIT when none is split', () => {
    // 22 graphemes × 38.5 px = 847 px at the floor > 820, yet each word fits on its own.
    const layout = layoutCaptionPage(page([['Midnight', 'Samwanga?', 'oka']]), halfEm, OPTIONS);
    const texts = layout.lines.map((line) => line.pieces.map((p) => p.text));
    expect(texts).toEqual([['Midnight', 'Samwanga?'], ['oka']]);
    expect(layout.issues).toEqual([]);
  });

  it('names only the split word in CAPTION_WORD_SPLIT', () => {
    const long = 'supercalifragilisticexpialidocious';
    const layout = layoutCaptionPage(page([['the', long]]), halfEm, OPTIONS);
    expect(layout.issues[0]?.message).toContain('word(s) 1 ');
  });

  it('never splits inside a Devanagari conjunct', () => {
    const word = 'क्षत्रिय'.repeat(8); // 24 graphemes × 38.5 = 924 px at the floor
    const layout = layoutCaptionPage(page([[word]]), halfEm, OPTIONS);
    const pieces = layout.lines.flatMap((line) => line.pieces.map((p) => p.text));
    expect(pieces.join('')).toBe(word);
    for (const piece of pieces) expect(piece.startsWith('्')).toBe(false);
    expect(pieces[0]?.endsWith('्')).toBe(false);
  });

  it('keeps the unit on each split piece so the highlight follows the word', () => {
    const layout = layoutCaptionPage(page([['x'.repeat(30)]]), halfEm, OPTIONS);
    const words = layout.lines.flatMap((line) => line.pieces.map((p) => p.unit.words[0]));
    expect(words).toEqual([0, 0]);
  });

  it('upper-cases before layout, so measuring and splitting see the final text', () => {
    const layout = layoutCaptionPage(page([['straße', 'नमस्ते']]), halfEm, {
      ...OPTIONS,
      uppercase: true,
    });
    // 'ß' becomes 'SS' (one grapheme more); Devanagari has no case and is unchanged.
    expect(layout.lines[0]?.pieces.map((piece) => [piece.text, piece.width])).toEqual([
      ['STRASSE', 7 * 48],
      ['नमस्ते', graphemeCount('नमस्ते') * 48],
    ]);
  });

  it('keeps the text as written without uppercase', () => {
    const layout = layoutCaptionPage(page([['straße']]), halfEm, OPTIONS);
    expect(layout.lines[0]?.pieces[0]?.text).toBe('straße');
  });
});

describe('captionLineFits', () => {
  it('checks a line at the smallest size, as layout measures it', () => {
    const fits = captionLineFits(halfEm, { ...OPTIONS, uppercase: true });
    // "abc ß" upper-cased is "ABC SS": 6 graphemes × 38.5 px = 231 px.
    const line = [unit('abc', 0), unit('ß', 1)];
    expect(fits(line)).toBe(true);
    expect(captionLineFits(halfEm, { ...OPTIONS, maxWidth: 230 })(line)).toBe(true);
    expect(captionLineFits(halfEm, { ...OPTIONS, maxWidth: 230, uppercase: true })(line)).toBe(
      false,
    );
  });
});
