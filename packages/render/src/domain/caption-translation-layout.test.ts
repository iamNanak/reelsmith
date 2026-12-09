import { describe, expect, it } from 'vitest';
import type { TextMeasurer } from '../ports/text-measurer.port.js';
import { layoutTranslation, translationTooLong } from './caption-translation-layout.js';
import { graphemeCount } from './scripts.js';

/** Every grapheme (spaces too) is half the font size wide, like the fake painter. */
const measurer: TextMeasurer = {
  measure: (text, fontPx) => graphemeCount(text) * fontPx * 0.5,
  fontMetrics: (fontPx) => ({ ascent: fontPx, capHeight: fontPx * 0.7, descent: fontPx * 0.2 }),
};

// At 62 px a line holds 26 graphemes in 820 px; at 60 px (the floor) it holds 27.
const options = { maxWidth: 820, fontPx: 62, minFontPx: 60, maxLines: 2, uppercase: false };
const texts = (text: string, extra: Partial<typeof options> = {}) =>
  layoutTranslation(text, measurer, { ...options, ...extra }).lines.map((line) => line.text);

describe('layoutTranslation', () => {
  it("keeps the look's size when the text fits on one line", () => {
    const laid = layoutTranslation('Nobody tells you this', measurer, options);
    expect(laid.fontPx).toBe(62);
    expect(laid.tooLong).toBe(false);
    expect(laid.lines.map((line) => line.text)).toEqual(['Nobody tells you this']);
    expect(laid.metrics).toEqual(measurer.fontMetrics(62));
  });

  it('wraps at word boundaries into up to maxLines lines', () => {
    expect(texts('Nobody tells you this about running a shop')).toEqual([
      'Nobody tells you this',
      'about running a shop',
    ]);
  });

  it('centres each line in the width', () => {
    const [line] = layoutTranslation('Nobody', measurer, options).lines;
    expect(line?.width).toBe(6 * 31);
    expect(line?.x).toBe((820 - 6 * 31) / 2);
  });

  it('shrinks towards the floor before using more lines (B11)', () => {
    const text = 'aaaaaaaaaaaaa bbbbbbbbbbbbb ccccccccccccc ddddddddddddd';
    const laid = layoutTranslation(text, measurer, options);
    expect(laid.fontPx).toBe(60);
    expect(laid.tooLong).toBe(false);
    expect(laid.lines.map((line) => line.text)).toEqual([
      'aaaaaaaaaaaaa bbbbbbbbbbbbb',
      'ccccccccccccc ddddddddddddd',
    ]);
  });

  it('at the floor adds lines past maxLines and says it is too long (B11)', () => {
    const text = 'aaaaaaaaaaaaa bbbbbbbbbbbbb ccccccccccccc ddddddddddddd eeeeeeee';
    const laid = layoutTranslation(text, measurer, options);
    expect(laid.fontPx).toBe(60);
    expect(laid.tooLong).toBe(true);
    expect(laid.lines).toHaveLength(3);
  });

  it('wraps a script without spaces by grapheme', () => {
    const text = '日本語のテキストはスペースがありません';
    expect(texts(text, { maxWidth: 300, fontPx: 60 })).toEqual([
      '日本語のテキストはス',
      'ペースがありません',
    ]);
  });

  it('cuts a word wider than a line at grapheme boundaries', () => {
    expect(texts('ab cdefghijkl', { maxWidth: 180, fontPx: 60, maxLines: 3 })).toEqual([
      'ab',
      'cdefgh',
      'ijkl',
    ]);
  });

  it("upper-cases only when the translation's own flag says so", () => {
    expect(texts('hello')).toEqual(['hello']);
    expect(texts('hello', { uppercase: true })).toEqual(['HELLO']);
  });

  it('upper-cases locale-independently: Turkish i becomes I, not İ; ß becomes SS (B16)', () => {
    expect(texts('istanbul', { uppercase: true })).toEqual(['ISTANBUL']);
    expect(texts('straße', { uppercase: true })).toEqual(['STRASSE']);
    // Scripts without case are unchanged.
    expect(texts('कोई नहीं', { uppercase: true })).toEqual(['कोई नहीं']);
  });
});

describe('translationTooLong', () => {
  it('is a warning naming the words and the line limit', () => {
    const issue = translationTooLong({ startWord: 3, endWord: 9 }, 2);
    expect(issue).toMatchObject({
      severity: 'warning',
      code: 'CAPTION_TRANSLATION_TOO_LONG',
      path: 'captions.translation',
    });
    expect(issue.message).toContain('3–9');
    expect(issue.message).toContain('2');
  });
});
