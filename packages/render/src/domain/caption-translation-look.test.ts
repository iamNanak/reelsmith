import { describe, expect, it } from 'vitest';
import { minTranslationPx } from './geometry.js';
import { parseCaptionPresets } from './caption-presets.js';

const ctx = {
  styleId: 'mural',
  fontFiles: ['Anton-Regular.ttf', 'Mukta-Bold.ttf'],
  designSize: { width: 1080, height: 1920 },
};
const base: Record<string, unknown> = {
  font: 'fonts/Anton-Regular.ttf',
  sizePx: 88,
  lineHeight: 1.15,
  color: '#FFFFFF',
  highlightColor: '#FFE14D',
  bottomY: 1480,
  uppercase: true,
};
const block = { sizePx: 62, lineHeight: 1.2, gapPx: 12, maxLines: 2, color: '#FFFFFF' };

function without(json: Record<string, unknown>, key: string) {
  return Object.fromEntries(Object.entries(json).filter(([k]) => k !== key));
}
function withBase(translation: unknown) {
  return { ...base, translation };
}
function withPreset(preset: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { ...base, defaultPreset: 'x', presets: { x: { label: 'X', ...preset } }, ...extra };
}
function designOf(json: unknown, id = 'default') {
  const result = parseCaptionPresets(json, ctx);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.presets.get(id)?.design;
}
function invalid(json: unknown, path: string, text?: string) {
  const result = parseCaptionPresets(json, ctx);
  if (result.ok) throw new Error('expected a failure');
  expect(result.error.code).toBe('CAPTIONS_INVALID');
  expect(result.error.message).toContain(path);
  if (text !== undefined)
    expect(`${result.error.message} ${result.error.hint ?? ''}`).toContain(text);
}

describe('minTranslationPx', () => {
  it('is 60 px at 1920 high and scales with the frame height', () => {
    expect(minTranslationPx(1920)).toBe(60);
    expect(minTranslationPx(1080)).toBe(34);
  });
});

describe('captions.json translation block', () => {
  it('an absent block means no translation design (no default)', () => {
    expect(designOf(base)?.translation).toBeUndefined();
    expect(designOf(withPreset({}), 'x')?.translation).toBeUndefined();
  });

  it('reads the base block, defaulting maxLines to 2 and uppercase to false', () => {
    const noLines = without(block, 'maxLines');
    expect(designOf(withBase(block))?.translation).toEqual({ ...block, uppercase: false });
    expect(designOf(withBase(noLines))?.translation).toEqual({
      ...noLines,
      maxLines: 2,
      uppercase: false,
    });
  });

  it('reads uppercase and a font as its family', () => {
    const tr = designOf(withBase({ ...block, uppercase: true, font: 'fonts/Mukta-Bold.ttf' }));
    expect(tr?.translation).toMatchObject({ uppercase: true, fontFamily: 'Mukta-Bold' });
  });

  it('a preset without its own block inherits the base block', () => {
    expect(designOf(withPreset({}, { translation: block }), 'x')?.translation?.sizePx).toBe(62);
  });

  it('a preset may add a block to a base without one', () => {
    expect(designOf(withPreset({ translation: block }), 'x')?.translation?.gapPx).toBe(12);
  });

  it('a preset block replaces the base block whole (no field merge)', () => {
    const preset = { sizePx: 70, lineHeight: 1.1, gapPx: 8, color: '#111111' };
    const tr = designOf(withPreset({ translation: preset }, { translation: block }), 'x');
    expect(tr?.translation).toEqual({ ...preset, maxLines: 2, uppercase: false });
  });

  it('rejects a block that is not an object and unknown keys', () => {
    invalid(withBase('big'), 'translation', 'object');
    invalid(withBase({ ...block, colour: '#FFFFFF' }), 'translation.colour');
    invalid(
      withPreset({ translation: { ...block, colour: '#FFFFFF' } }),
      'presets.x.translation.colour',
    );
  });

  it('requires sizePx, lineHeight, gapPx and color', () => {
    for (const key of ['sizePx', 'lineHeight', 'gapPx', 'color']) {
      invalid(withBase(without(block, key)), `translation.${key}`);
    }
  });

  it('sizePx runs from 60 px at 1920 high up to the main size limit', () => {
    expect(designOf(withBase({ ...block, sizePx: 60 }))?.translation?.sizePx).toBe(60);
    expect(designOf(withBase({ ...block, sizePx: 160 }))?.translation?.sizePx).toBe(160);
    invalid(withBase({ ...block, sizePx: 59 }), 'translation.sizePx', '60');
    invalid(withBase({ ...block, sizePx: 161 }), 'translation.sizePx', '160');
    invalid(withBase({ ...block, sizePx: '62' }), 'translation.sizePx');
  });

  it('sizePx floor follows the design canvas height', () => {
    const small = { ...ctx, designSize: { width: 608, height: 1080 } };
    const ok = parseCaptionPresets(
      { ...base, sizePx: 60, bottomY: 800, translation: { ...block, sizePx: 34 } },
      small,
    );
    expect(ok.ok).toBe(true);
    const bad = parseCaptionPresets(
      { ...base, sizePx: 60, bottomY: 800, translation: { ...block, sizePx: 33 } },
      small,
    );
    expect(bad.ok).toBe(false);
  });

  it('maxLines is a whole number from 1 to 3', () => {
    expect(designOf(withBase({ ...block, maxLines: 3 }))?.translation?.maxLines).toBe(3);
    for (const maxLines of [0, 4, 1.5, '2'])
      invalid(withBase({ ...block, maxLines }), 'translation.maxLines');
  });

  it('lineHeight and gapPx stay in sane ranges', () => {
    invalid(withBase({ ...block, lineHeight: 0 }), 'translation.lineHeight');
    invalid(withBase({ ...block, lineHeight: 3 }), 'translation.lineHeight');
    invalid(withBase({ ...block, gapPx: -1 }), 'translation.gapPx');
    invalid(withBase({ ...block, gapPx: 500 }), 'translation.gapPx');
    expect(designOf(withBase({ ...block, gapPx: 0 }))?.translation?.gapPx).toBe(0);
  });

  it('color is #RRGGBB or #RRGGBBAA like the main colour', () => {
    expect(designOf(withBase({ ...block, color: '#ffffff80' }))?.translation?.color).toBe(
      '#ffffff80',
    );
    invalid(withBase({ ...block, color: 'white' }), 'translation.color');
    invalid(withBase({ ...block, color: '#FFF' }), 'translation.color');
  });

  it('uppercase must be a boolean', () => {
    invalid(withBase({ ...block, uppercase: 'yes' }), 'translation.uppercase');
  });

  it('font is checked like the main font: path shape, then presence in fonts/', () => {
    invalid(withBase({ ...block, font: 'Mukta.ttf' }), 'translation.font');
    const result = parseCaptionPresets(withBase({ ...block, font: 'fonts/Nope.ttf' }), ctx);
    if (result.ok) throw new Error('expected a failure');
    expect(result.error.code).toBe('FONT_MISSING');
  });

  it('names the preset in a preset block error', () => {
    invalid(withPreset({ translation: { ...block, sizePx: 10 } }), 'presets.x.translation.sizePx');
  });

  it('needs room above bottomY for the main lines and the translation block', () => {
    // Two 88 px lines at 1.15 are 202 px; the block is 12 + 2 × 74 = 160 px: bottomY ≥ 362.
    expect(designOf({ ...withBase(block), bottomY: 362 })?.translation).toBeDefined();
    invalid({ ...withBase(block), bottomY: 361 }, 'bottomY', 'translation');
    invalid(withPreset({ bottomY: 361, translation: block }), 'presets.x.bottomY', 'translation');
  });
});
