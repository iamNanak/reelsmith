import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign } from '../domain/caption-paint.js';
import { implicitPresetSet, type CaptionPresetSet } from '../domain/caption-presets.js';
import { resolveCaptionDesign } from './resolve-caption-design.js';

const base = DEFAULT_CAPTION_DESIGN;
const box: CaptionDesign = { ...base, fontPx: 77 };
const set: CaptionPresetSet = {
  defaultId: 'plain',
  presets: new Map([
    ['plain', { label: 'Plain', design: base }],
    ['karaoke-box', { label: 'Karaoke box', design: box }],
  ]),
};
const at = { designSize: { width: 1080, height: 1920 }, styleId: 'billboard' };
const ctx = { ...at, fallback: base };
const boxFallback = { ...at, fallback: box };

describe('resolveCaptionDesign', () => {
  it('uses the fallback when the style has no preset set', () => {
    expect(resolveCaptionDesign(undefined, {}, ctx)).toEqual({ design: base, issues: [] });
  });

  it("returns the set's default design when no preset is asked for", () => {
    expect(resolveCaptionDesign(set, {}, boxFallback)).toEqual({ design: base, issues: [] });
  });

  it('returns the asked-for preset design', () => {
    const resolved = resolveCaptionDesign(set, { preset: 'karaoke-box' }, ctx);
    expect(resolved).toEqual({ design: box, issues: [] });
  });

  it("falls back to the set's default for an unknown preset and says so", () => {
    const resolved = resolveCaptionDesign(set, { preset: 'karaoke-bx' }, boxFallback);
    expect(resolved.design).toBe(base);
    expect(resolved.issues).toEqual([
      {
        severity: 'error',
        code: 'CAPTION_PRESET_UNKNOWN',
        path: 'captions.preset',
        message: 'There is no caption preset "karaoke-bx" in style "billboard".',
        hint: 'Did you mean `karaoke-box`?',
      },
    ]);
  });

  it('lists the presets when no id is close', () => {
    const resolved = resolveCaptionDesign(set, { preset: 'zzzzzzzzzz' }, boxFallback);
    expect(resolved.issues[0]?.hint).toBe('Presets: plain, karaoke-box.');
  });

  it('treats a style without captions.json as having only the implicit default', () => {
    expect(resolveCaptionDesign(undefined, { preset: 'default' }, ctx).issues).toEqual([]);
    const resolved = resolveCaptionDesign(undefined, { preset: 'two-lines' }, ctx);
    expect(resolved.issues.map((issue) => issue.hint)).toEqual(['Presets: default.']);
  });

  it("applies the plan's tweaks to the chosen preset", () => {
    const resolved = resolveCaptionDesign(set, { tweaks: { sizePx: 100 } }, ctx);
    expect(resolved).toEqual({ design: { ...base, fontPx: 100 }, issues: [] });
  });

  it('checks tweaks against the design canvas it is given', () => {
    const small = { ...ctx, designSize: { width: 720, height: 1280 } };
    const tweaks = { sizePx: 60 };
    const implicit = implicitPresetSet(base);
    expect(resolveCaptionDesign(implicit, { tweaks }, small).issues).toEqual([]);
    const codes = resolveCaptionDesign(implicit, { tweaks }, ctx).issues.map((i) => i.code);
    expect(codes).toEqual(['CAPTION_TWEAK_INVALID']);
  });

  describe('bilingual (a translation is drawn)', () => {
    const translation = {
      sizePx: 62,
      lineHeight: 1.2,
      gapPx: 12,
      maxLines: 2,
      color: '#FFFFFF',
      uppercase: false,
    } as const;
    // bottomY 400 (inset 1136): 88 px lines and the 160 px block fit; 120 px lines do not.
    const second: CaptionDesign = { ...base, bottomInsetPx: 1136, translation };
    const bilingualSet = implicitPresetSet(second);

    it("keeps the style's translation block only when the reel draws one", () => {
      expect(resolveCaptionDesign(bilingualSet, { bilingual: true }, ctx).design).toBe(second);
      const plain = resolveCaptionDesign(bilingualSet, {}, ctx).design;
      expect('translation' in plain).toBe(false);
      expect(plain).toEqual({ ...base, bottomInsetPx: 1136 });
      const off = resolveCaptionDesign(bilingualSet, { bilingual: false }, ctx).design;
      expect(off).toEqual(plain);
    });

    it('checks tweak room against the translation block only when bilingual', () => {
      const tweaks = { sizePx: 120 };
      expect(resolveCaptionDesign(bilingualSet, { tweaks }, ctx).issues).toEqual([]);
      const issues = resolveCaptionDesign(bilingualSet, { tweaks, bilingual: true }, ctx).issues;
      expect(issues.map((issue) => issue.code)).toEqual(['CAPTION_TWEAK_INVALID']);
    });
  });
});
