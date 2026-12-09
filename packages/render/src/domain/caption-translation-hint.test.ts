import { describe, expect, it } from 'vitest';
import type { TranslationDesign, Treatment } from './caption-axes.js';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign } from './caption-paint.js';
import { translationLengthHints, translationSummary } from './caption-translation-hint.js';

const DESIGN_SIZE = { width: 1080, height: 1920 };
const TRANSLATION: TranslationDesign = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFFFFF',
  uppercase: false,
};

function design(translation?: Partial<TranslationDesign>, treatment?: Treatment): CaptionDesign {
  return {
    ...DEFAULT_CAPTION_DESIGN,
    ...(treatment === undefined ? {} : { treatment }),
    ...(translation === undefined ? {} : { translation: { ...TRANSLATION, ...translation } }),
  };
}

describe('translationSummary', () => {
  it('is undefined for a design without a second line', () => {
    expect(translationSummary(design(), DESIGN_SIZE)).toBeUndefined();
  });

  it('gives the size, about how many characters fit a line, and the line limit', () => {
    // 820 px safe width / (62 px × 0.6 em per character) = 22.
    expect(translationSummary(design({}), DESIGN_SIZE)).toEqual({
      sizePx: 62,
      charsPerLine: 22,
      maxLines: 2,
    });
  });

  it('narrows the line by a box treatment’s side padding', () => {
    const box: Treatment = {
      kind: 'box',
      shape: 'line',
      color: '#000000',
      radiusPx: 8,
      padX: 24,
      padY: 6,
    };
    expect(translationSummary(design({}, box), DESIGN_SIZE)?.charsPerLine).toBe(20);
  });

  it('never reports a size under the 60 px floor', () => {
    expect(translationSummary(design({ sizePx: 40, maxLines: 3 }), DESIGN_SIZE)).toEqual({
      sizePx: 60,
      charsPerLine: 22,
      maxLines: 3,
    });
  });
});

describe('translationLengthHints', () => {
  const summary = { sizePx: 62, charsPerLine: 10, maxLines: 2 };

  it('warns for a segment longer than lines × characters, naming its words', () => {
    const segments = [
      { startWord: 0, endWord: 3, text: 'twenty characters!!!' },
      { startWord: 4, endWord: 9, text: 'this one has twenty-one' },
    ];
    expect(translationLengthHints(segments, summary)).toEqual([
      {
        severity: 'warning',
        code: 'CAPTION_TRANSLATION_TOO_LONG',
        path: 'captions.translation.segments[1]',
        message:
          'The translation of words 4–9 has 23 characters; this preset’s second line holds about 10 per line, up to 2 lines, so it may need an extra line, which pushes the main line up on that page.',
        hint: 'Shorten that translation, or split the segment into shorter phrases.',
      },
    ]);
  });

  it('counts what a reader sees as one character (graphemes)', () => {
    const hindi = 'नमस्ते'.repeat(4); // 24 code points, at most 16 graphemes
    expect(translationLengthHints([{ startWord: 0, endWord: 0, text: hindi }], summary)).toEqual(
      [],
    );
  });
});
