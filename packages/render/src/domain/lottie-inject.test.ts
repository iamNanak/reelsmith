import { describe, expect, it } from 'vitest';
import { hookBoxFixture } from '../../test/fixtures/hook-box-fixture.js';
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

function hookInjected(values: Parameters<typeof injectSlots>[1]): unknown {
  const result = injectSlots(hookBoxFixture(), values);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** Plate layers sit at 1 (static size) and 3 (keyframed size) in the hook fixture. */
const RECT = (layer: number) => ['layers', layer, 'shapes', 0, 'it', 0, 's'] as const;
const PLATE_FILL = (layer: number) => ['layers', layer, 'shapes', 0, 'it', 1, 'c', 'k'] as const;
const LINE = (layer: number) => ['layers', layer, 't', 'd', 'k', 0, 's', 't'] as const;
/** Designed plates are 400 px wide around a 300 px placeholder: 100 px padding. */
const FIT = { textWidthPx: 500, designedTextWidthPx: 300 };

describe('injectSlots on box: plates (hook card)', () => {
  it('sets a static plate width to the text width plus the designed padding', () => {
    const lottie = hookInjected({ texts: {}, colors: {}, boxes: { 'line-1': FIT } });
    expect(dig(lottie, ...RECT(1), 'k')).toEqual([600, 120]);
  });

  it('never makes a plate narrower than zero', () => {
    const fit = { textWidthPx: 0, designedTextWidthPx: 1000 };
    const lottie = hookInjected({ texts: {}, colors: {}, boxes: { 'line-1': fit } });
    expect(dig(lottie, ...RECT(1), 'k')).toEqual([0, 120]);
  });

  it('scales keyframed widths proportionally and keeps heights and timing', () => {
    const lottie = hookInjected({ texts: {}, colors: {}, boxes: { 'line-2': FIT } });
    const keys = dig(lottie, ...RECT(3), 'k') as { t: number; s: number[] }[];
    expect(keys.map((key) => [key.t, key.s])).toEqual([
      [0, [0, 120]],
      [10, [600, 120]],
    ]);
    expect(keys[0]).toMatchObject({ o: { x: [0.3], y: [0] }, i: { x: [0.7], y: [1] } });
  });

  it('empties an unused line and hides its plate with layer opacity 0', () => {
    const values = { texts: { 'line-2': '' }, colors: {}, boxes: { 'line-2': 'hidden' as const } };
    const lottie = hookInjected(values);
    expect(dig(lottie, ...LINE(2))).toBe('');
    expect(dig(lottie, 'layers', 3, 'ks', 'o')).toEqual({ a: 0, k: 0 });
    expect(dig(lottie, 'layers', 3, 'ks', 'p')).toEqual(
      dig(hookBoxFixture(), 'layers', 3, 'ks', 'p'),
    );
    expect(dig(lottie, ...RECT(3))).toEqual(dig(hookBoxFixture(), ...RECT(3)));
  });

  it('fills palette colours on every plate and changes nothing else', () => {
    const lottie = hookInjected({ texts: {}, colors: { plate: '#00FF00' }, boxes: {} });
    expect([1, 3].map((layer) => dig(lottie, ...PLATE_FILL(layer)))).toEqual([
      [0, 1, 0, 1],
      [0, 1, 0, 1],
    ]);
    const expected = hookBoxFixture();
    for (const layer of [1, 3]) {
      const fill = dig(expected, ...PLATE_FILL(layer).slice(0, -1)) as Record<string, unknown>;
      fill.k = [0, 1, 0, 1];
    }
    expect(lottie).toEqual(expected);
  });

  it('fails on an unknown box, suggesting the closest one', () => {
    const result = injectSlots(hookBoxFixture(), {
      texts: {},
      colors: {},
      boxes: { 'line-3': 'hidden' },
    });
    expect(result.ok ? undefined : result.error).toMatchObject({
      code: 'TEMPLATE_SLOT_MISSING',
      hint: expect.stringContaining('box:line-') as unknown,
    });
  });

  it('fails on widths that are negative or not finite', () => {
    for (const textWidthPx of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const fit = { textWidthPx, designedTextWidthPx: 300 };
      const result = injectSlots(hookBoxFixture(), {
        texts: {},
        colors: {},
        boxes: { 'line-1': fit },
      });
      expect(result.ok ? undefined : result.error.code).toBe('SLOT_BOX_INVALID');
    }
  });
});
