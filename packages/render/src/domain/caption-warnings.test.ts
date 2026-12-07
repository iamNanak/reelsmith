import { describe, expect, it } from 'vitest';
import type { CaptionUnit } from './caption-units.js';
import { captionGlyphIssues, captionScriptIssues } from './caption-warnings.js';

function unit(text: string, word: number): CaptionUnit {
  return { words: [word], text, emphasis: false, startMs: 0, endMs: 1, highlightEndMs: 1 };
}

describe('captionScriptIssues', () => {
  it('is quiet for Latin, Devanagari and emoji', () => {
    expect(captionScriptIssues([unit('किसी', 0), unit('store 🔥', 1)])).toEqual([]);
  });

  it('warns once, listing the right-to-left words', () => {
    const issues = captionScriptIssues([unit('hi', 0), unit('مرحبا', 1), unit('שלום', 2)]);
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_RTL_UNSUPPORTED',
        path: 'captions',
        message: expect.stringContaining('1, 2') as unknown,
      }),
    ]);
  });
});

describe('captionGlyphIssues', () => {
  /** Fake font coverage: only § is missing. */
  const onlySectionMissing = (text: string) => Array.from(text).filter((char) => char === '§');

  it('is quiet when every character is covered', () => {
    expect(captionGlyphIssues([unit('store 🔥', 0)], onlySectionMissing)).toEqual([]);
  });

  it('warns once, listing the characters and words', () => {
    const issues = captionGlyphIssues(
      [unit('a§', 0), unit('ok', 1), unit('§', 2)],
      onlySectionMissing,
    );
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_GLYPH_MISSING',
        message: expect.stringContaining('words 0, 2') as unknown,
      }),
    ]);
  });
});
