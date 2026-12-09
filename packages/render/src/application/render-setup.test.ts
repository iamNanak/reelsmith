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

describe('layoutCaptions translation fonts and glyphs', () => {
  it('warns CAPTION_GLYPH_MISSING at captions.translation for characters no font draws (B14)', () => {
    const han = [
      { startWord: 0, endWord: 1, text: '没人告诉你' },
      { startWord: 2, endWord: 2, text: 'esto' },
      { startWord: 3, endWord: 3, text: '这个' },
    ];
    const setup = layoutCaptions(painter, { captionUnits, translationSegments: han }, bilingual);
    const glyphs = setup.issues.filter((issue) => issue.code === 'CAPTION_GLYPH_MISSING');
    expect(glyphs).toHaveLength(1);
    expect(glyphs[0]?.path).toBe('captions.translation');
    expect(glyphs[0]?.severity).toBe('warning');
    expect(glyphs[0]?.message).toContain('0–1');
    expect(glyphs[0]?.message).toContain('3–3');
    expect(glyphs[0]?.message).not.toContain('2–2');
  });

  it('checks the translation as drawn: upper-cased only by its own flag', () => {
    const seen: string[] = [];
    const spy = {
      ...painter,
      missingGlyphs: (text: string) => {
        seen.push(text);
        return [];
      },
    };
    const upper = captionLookFor(layout, {
      ...DEFAULT_CAPTION_DESIGN,
      translation: { ...translation, uppercase: true },
    });
    layoutCaptions(spy, { captionUnits, translationSegments: segments }, upper);
    expect(seen).toContain('NADIE TE DICE');
  });

  it('warns nothing for the translation when the look draws none', () => {
    const han = [{ startWord: 0, endWord: 1, text: '没人告诉你' }];
    const setup = layoutCaptions(painter, { captionUnits, translationSegments: han }, plain);
    expect(setup.issues).toEqual([]);
  });

  it("measures and checks the translation with the painter's translation fonts when it has them", () => {
    const own = {
      measurer: {
        ...painter.measurer,
        measure: (text: string, fontPx: number) => text.length * fontPx * 2,
      },
      missingGlyphs: (text: string) => (text.includes('esto') ? ['e'] : []),
    };
    const setup = layoutCaptions(
      { ...painter, translation: own },
      { captionUnits, translationSegments: segments },
      bilingual,
    );
    // 4 graphemes × 62 px × 2 = 496 px wide with the translation measurer (124 with the main one).
    expect(setup.translations[1]?.lines[0]?.width).toBe(496);
    const glyphs = setup.issues.filter((issue) => issue.code === 'CAPTION_GLYPH_MISSING');
    expect(glyphs.map((issue) => issue.path)).toEqual(['captions.translation']);
  });

  it('names the translation font chain, not the bundled fonts, in CAPTION_GLYPH_MISSING', () => {
    const han = [{ startWord: 0, endWord: 1, text: '没人告诉你' }];
    const setup = layoutCaptions(painter, { captionUnits, translationSegments: han }, bilingual);
    const glyphs = setup.issues.filter((issue) => issue.code === 'CAPTION_GLYPH_MISSING');
    expect(glyphs[0]?.message).toMatch(/^No font in the translation's font chain can draw /);
  });
});

describe('layoutCaptions with a fully cut segment', () => {
  // Words 5–6 are not in the timeline (cut): that segment never shows.
  const cut = { startWord: 5, endWord: 6, text: `没人 ${'abcd '.repeat(20).trim()}` };

  it('warns neither TOO_LONG nor GLYPH_MISSING for a segment that never shows', () => {
    const setup = layoutCaptions(
      painter,
      { captionUnits, translationSegments: [...segments, cut] },
      bilingual,
    );
    expect(setup.issues).toEqual([]);
  });

  it('keeps the pages and the kept segments’ layouts as they were', () => {
    const kept = layoutCaptions(
      painter,
      { captionUnits, translationSegments: segments },
      bilingual,
    );
    const withCut = layoutCaptions(
      painter,
      { captionUnits, translationSegments: [...segments, cut] },
      bilingual,
    );
    expect(withCut.pages).toEqual(kept.pages);
    expect(withCut.translations.slice(0, 2)).toEqual(kept.translations);
  });
});
