import { describe, expect, it } from 'vitest';
import { applyCaptionTweaks } from './caption-tweaks.js';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign } from './caption-paint.js';

const ctx = { designSize: { width: 1080, height: 1920 } };
// Safe box is y 0-1536 on 1080x1920; bottomY 1480 => inset 56.
const base: CaptionDesign = {
  ...DEFAULT_CAPTION_DESIGN,
  fontPx: 88,
  lineHeight: 1.15,
  bottomInsetPx: 56,
  lines: { kind: 'lines', max: 2, chars: 18 },
  highlight: { kind: 'colour' },
};
const popDesign: CaptionDesign = { ...base, highlight: { kind: 'pop', scale: 1.1, ms: 200 } };

describe('applyCaptionTweaks', () => {
  it('returns the design unchanged and no issues for undefined tweaks', () => {
    const out = applyCaptionTweaks(base, undefined, ctx);
    expect(out.design).toBe(base);
    expect(out.issues).toEqual([]);
  });

  it('lines tweak replaces the rule', () => {
    expect(applyCaptionTweaks(base, { lines: 'word' }, ctx).design.lines).toEqual({ kind: 'word' });
    const two = applyCaptionTweaks(base, { lines: { max: 1, chars: 12 } }, ctx);
    expect(two.design.lines).toEqual({ kind: 'lines', max: 1, chars: 12 });
  });

  it('applies sizePx 110', () => {
    const out = applyCaptionTweaks(base, { sizePx: 110 }, ctx);
    expect(out.design.fontPx).toBe(110);
    expect(out.issues).toEqual([]);
  });

  it('reports sizePx below minTextPx as CAPTION_TWEAK_INVALID', () => {
    const out = applyCaptionTweaks(base, { sizePx: 10 }, ctx);
    expect(out.design.fontPx).toBe(88);
    expect(out.issues).toHaveLength(1);
    expect(out.issues[0]).toMatchObject({
      severity: 'error',
      code: 'CAPTION_TWEAK_INVALID',
      path: 'captions.tweaks.sizePx',
    });
  });

  it('reports sizePx 160 with two lines that no longer fit', () => {
    const tight = { ...base, bottomInsetPx: 1236 };
    const out = applyCaptionTweaks(tight, { sizePx: 160 }, ctx);
    expect(out.design.fontPx).toBe(88);
    expect(out.issues[0]).toMatchObject({
      code: 'CAPTION_TWEAK_INVALID',
      path: 'captions.tweaks.sizePx',
    });
  });

  it('ignores pop on a karaoke preset with a warning', () => {
    const karaoke = { ...base, highlight: { kind: 'karaoke', upcomingColor: '#888888' } } as const;
    const out = applyCaptionTweaks(karaoke, { pop: { scale: 1.2 } }, ctx);
    expect(out.design.highlight).toEqual(karaoke.highlight);
    expect(out.issues).toMatchObject([
      { severity: 'warning', code: 'CAPTION_TWEAK_IGNORED', path: 'captions.tweaks.pop' },
    ]);
  });

  it('pop spacing tweak beats the preset, and keeps scale and ms', () => {
    const full = applyCaptionTweaks(popDesign, { pop: { spacing: 'full' } }, ctx);
    expect(full.design.highlight).toEqual({ kind: 'pop', scale: 1.1, ms: 200, spacing: 'full' });
    expect(full.issues).toEqual([]);
    const presetFull: CaptionDesign = {
      ...popDesign,
      highlight: { kind: 'pop', scale: 1.1, ms: 200, spacing: 'full' },
    };
    const keep = applyCaptionTweaks(presetFull, { pop: { spacing: 'keep' } }, ctx);
    expect(keep.design.highlight).toEqual({ kind: 'pop', scale: 1.1, ms: 200, spacing: 'keep' });
    const scaleOnly = applyCaptionTweaks(presetFull, { pop: { scale: 1.2 } }, ctx);
    expect(scaleOnly.design.highlight).toEqual({
      kind: 'pop',
      scale: 1.2,
      ms: 200,
      spacing: 'full',
    });
  });

  it('ignores pop spacing on a preset that does not pop, with a warning', () => {
    const out = applyCaptionTweaks(base, { pop: { spacing: 'full' } }, ctx);
    expect(out.design).toEqual(base);
    expect(out.issues).toEqual([
      expect.objectContaining({ code: 'CAPTION_TWEAK_IGNORED', path: 'captions.tweaks.pop' }),
    ]);
  });

  it('a pop scale reverted for room keeps the spacing tweak', () => {
    const edge = { ...popDesign, bottomInsetPx: 1536 - 208 };
    const out = applyCaptionTweaks(edge, { pop: { scale: 1.2, spacing: 'full' } }, ctx);
    expect(out.design.highlight).toEqual({ kind: 'pop', scale: 1.1, ms: 200, spacing: 'full' });
  });

  it('applies pop scale 1.2 and keeps ms when absent', () => {
    const out = applyCaptionTweaks(popDesign, { pop: { scale: 1.2 } }, ctx);
    expect(out.design.highlight).toEqual({ kind: 'pop', scale: 1.2, ms: 200 });
    const ms = applyCaptionTweaks(popDesign, { pop: { ms: 150 } }, ctx);
    expect(ms.design.highlight).toEqual({ kind: 'pop', scale: 1.1, ms: 150 });
  });

  it('bottomY 1400 moves bottomInsetPx', () => {
    const out = applyCaptionTweaks(base, { bottomY: 1400 }, ctx);
    expect(out.design.bottomInsetPx).toBe(136);
    expect(out.issues).toEqual([]);
  });

  it('applies uppercase', () => {
    expect(applyCaptionTweaks(base, { uppercase: false }, ctx).design.uppercase).toBe(false);
  });

  it('names the allowed bottomY range in a room failure', () => {
    const tight = { ...base, bottomInsetPx: 1236 };
    const out = applyCaptionTweaks(tight, { sizePx: 160 }, ctx);
    expect(out.issues[0]?.message).toMatch(/bottomY must be \d+ to 1536/);
    expect(out.issues[0]?.hint).toMatch(/combination/);
  });

  it('reverts a pop scale that makes the caption overflow', () => {
    const edge = { ...popDesign, bottomInsetPx: 1536 - 208 };
    expect(applyCaptionTweaks(edge, undefined, ctx).issues).toEqual([]);
    const out = applyCaptionTweaks(edge, { pop: { scale: 1.2 } }, ctx);
    expect(out.design.highlight).toEqual({ kind: 'pop', scale: 1.1, ms: 200 });
    expect(out.issues).toMatchObject([
      { code: 'CAPTION_TWEAK_INVALID', path: 'captions.tweaks.pop' },
    ]);
  });

  it('reports captions.tweaks when nothing is left to revert and it still does not fit', () => {
    const bad = { ...base, bottomInsetPx: 1400 };
    const out = applyCaptionTweaks(bad, { uppercase: true }, ctx);
    expect(out.issues).toMatchObject([{ code: 'CAPTION_TWEAK_INVALID', path: 'captions.tweaks' }]);
  });
});

describe('applyCaptionTweaks with a translation block (B21)', () => {
  // Rows of round(62 × 1.2) = 74 px: the block takes 12 + 2 × 74 = 160 px under the main lines.
  const translation = {
    sizePx: 62,
    lineHeight: 1.2,
    gapPx: 12,
    maxLines: 2,
    color: '#FFFFFF',
    uppercase: false,
  } as const;
  // bottomY 400: two 88 px lines (202 px) and the block (160 px) fit; two 120 px lines do not.
  const high = { ...base, bottomInsetPx: 1136 };
  const bilingual = { ...high, translation };

  it('reports a sizePx that only fits without the translation', () => {
    expect(applyCaptionTweaks(high, { sizePx: 120 }, ctx).issues).toEqual([]);
    const out = applyCaptionTweaks(bilingual, { sizePx: 120 }, ctx);
    expect(out.design.fontPx).toBe(88);
    expect(out.issues).toMatchObject([
      { severity: 'error', code: 'CAPTION_TWEAK_INVALID', path: 'captions.tweaks.sizePx' },
    ]);
    expect(out.issues[0]?.message).toContain('translation');
  });

  it('reports a bottomY that leaves no room for the translation block', () => {
    expect(applyCaptionTweaks(high, { bottomY: 300 }, ctx).issues).toEqual([]);
    const out = applyCaptionTweaks(bilingual, { bottomY: 300 }, ctx);
    expect(out.design.bottomInsetPx).toBe(1136);
    expect(out.issues).toMatchObject([
      { code: 'CAPTION_TWEAK_INVALID', path: 'captions.tweaks.bottomY' },
    ]);
    expect(out.issues[0]?.message).toMatch(/bottomY must be 362 to 1536/);
  });
});
