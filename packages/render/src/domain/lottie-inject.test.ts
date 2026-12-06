import { describe, expect, it } from 'vitest';
import { lottieFixture } from '../../test/fixtures/lottie-fixture.js';
import { injectSlots } from './lottie-inject.js';

/** Reads raw JSON by path, e.g. dig(doc, 'layers', 1, 'shapes'). */
function dig(value: unknown, ...path: (string | number)[]): unknown {
  return path.reduce<unknown>((current, key) => {
    if (typeof current !== 'object' || current === null) return undefined;
    return (current as Record<string | number, unknown>)[key];
  }, value);
}

function injected(values: Parameters<typeof injectSlots>[1]): unknown {
  const result = injectSlots(lottieFixture(), values);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const HERO_KEYS = ['assets', 0, 'layers', 0, 't', 'd', 'k'] as const;
const FILLS = ['layers', 1, 'shapes', 0, 'it'] as const;
const EFFECT_KEYS = ['layers', 1, 'ef', 0, 'ef', 1, 'v', 'k'] as const;

describe('injectSlots', () => {
  it('replaces the text in every keyframe of the slot layer, keeping font and size', () => {
    const lottie = injected({ texts: { hero: 'store' }, colors: {} });
    expect([0, 1].map((i) => dig(lottie, ...HERO_KEYS, i, 's', 't'))).toEqual(['store', 'store']);
    expect([0, 1].map((i) => dig(lottie, ...HERO_KEYS, i, 's', 's'))).toEqual([300, 320]);
  });

  it('sets a static fill colour and keeps its alpha', () => {
    const lottie = injected({ texts: {}, colors: { accent: '#C6FF00' } });
    expect(dig(lottie, ...FILLS, 1, 'c', 'k')).toEqual([198 / 255, 1, 0, 1]);
    expect(dig(lottie, ...FILLS, 2, 'c', 'k')).toEqual([0, 0, 1, 1]);
  });

  it('sets every keyframe of an animated Fill effect colour', () => {
    const lottie = injected({ texts: {}, colors: { accent: '#000000' } });
    expect([0, 1].map((i) => dig(lottie, ...EFFECT_KEYS, i, 's'))).toEqual([
      [0, 0, 0, 1],
      [0, 0, 0, 1],
    ]);
  });

  it('never changes the input document', () => {
    const original = lottieFixture();
    injectSlots(original, { texts: { hero: 'x' }, colors: { accent: '#000000' } });
    expect(original).toEqual(lottieFixture());
  });

  it('fails on a slot the template does not have, suggesting the closest one', () => {
    const result = injectSlots(lottieFixture(), { texts: { heroo: 'x' }, colors: {} });
    expect(result.ok ? undefined : result.error).toMatchObject({
      code: 'TEMPLATE_SLOT_MISSING',
      hint: expect.stringContaining('slot:hero') as unknown,
    });
  });

  it('fails on a bad colour', () => {
    const result = injectSlots(lottieFixture(), { texts: {}, colors: { accent: 'lime' } });
    expect(result.ok ? undefined : result.error.code).toBe('SLOT_COLOR_INVALID');
  });

  it('passes template errors through (embedded glyphs)', () => {
    const lottie = { ...lottieFixture(), chars: [{ ch: 'A' }] };
    const result = injectSlots(lottie, { texts: { hero: 'x' }, colors: {} });
    expect(result.ok ? undefined : result.error.code).toBe('TEMPLATE_GLYPHS_EMBEDDED');
  });
});
