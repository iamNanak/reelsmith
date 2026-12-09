import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { captionLookFor, DEFAULT_CAPTION_DESIGN } from '../domain/caption-paint.js';
import type { CaptionUnit } from '../domain/caption-units.js';
import { frameLayout } from '../domain/frame-layout.js';
import { layoutCaptions } from './render-setup.js';

const NINE_SIXTEEN = canvasSize('9:16');
const translation = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFFFFF',
  uppercase: false,
} as const;
const layout = frameLayout(NINE_SIXTEEN, NINE_SIXTEEN);
const bilingual = captionLookFor(layout, { ...DEFAULT_CAPTION_DESIGN, translation });
const plain = captionLookFor(layout);
const painter = createFakePainter();

function unit(word: number, text: string): CaptionUnit {
  const startMs = word * 300;
  return {
    words: [word],
    text,
    emphasis: false,
    startMs,
    endMs: startMs + 300,
    highlightEndMs: startMs + 300,
  };
}
const captionUnits = [unit(0, 'Nobody'), unit(1, 'tells'), unit(2, 'you'), unit(3, 'this')];
const segments = [
  { startWord: 0, endWord: 1, text: 'Nadie te dice' },
  { startWord: 2, endWord: 2, text: 'esto' },
];

describe('layoutCaptions with a translation', () => {
  it('lays out each segment once and shares it with its pages', () => {
    const setup = layoutCaptions(
      painter,
      { captionUnits, translationSegments: segments },
      bilingual,
    );
    expect(setup.translations.map((t) => t.lines.map((line) => line.text))).toEqual([
      ['Nadie te dice'],
      ['esto'],
    ]);
    expect(setup.pages.map((page) => page.translation?.segment)).toEqual([0, 1, undefined]);
    expect(setup.layouts[0]?.translation).toBe(setup.translations[0]);
    expect(setup.layouts[1]?.translation).toBe(setup.translations[1]);
    expect('translation' in (setup.layouts[2] ?? {})).toBe(false);
    expect(setup.issues).toEqual([]);
  });

  it('warns CAPTION_TRANSLATION_TOO_LONG once for a segment past maxLines (B11)', () => {
    const long = [{ startWord: 0, endWord: 3, text: 'abcd '.repeat(20).trim() }];
    const setup = layoutCaptions(painter, { captionUnits, translationSegments: long }, bilingual);
    expect(setup.issues.map((issue) => issue.code)).toEqual(['CAPTION_TRANSLATION_TOO_LONG']);
    expect(setup.issues[0]?.message).toContain('0–3');
  });

  it('lays out no translation when the look has none (style without a block)', () => {
    const setup = layoutCaptions(painter, { captionUnits, translationSegments: segments }, plain);
    expect(setup.translations).toEqual([]);
    expect(setup.layouts.some((laid) => 'translation' in laid)).toBe(false);
  });
});
