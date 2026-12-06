import { describe, expect, it } from 'vitest';
import { lottieFixture } from '../../test/fixtures/lottie-fixture.js';
import { findTemplateSlots } from './lottie-layers.js';

function errorCode(lottie: unknown): string | undefined {
  const result = findTemplateSlots(lottie);
  return result.ok ? undefined : result.error.code;
}

describe('findTemplateSlots', () => {
  it('finds text slots inside precomps and colour slots on fills and Fill effects', () => {
    const result = findTemplateSlots(lottieFixture());
    expect(result).toEqual({ ok: true, value: { texts: ['hero'], colors: ['accent'] } });
  });

  it('rejects a document that is not a Lottie', () => {
    expect(errorCode(null)).toBe('TEMPLATE_INVALID');
    expect(errorCode({ fr: 30 })).toBe('TEMPLATE_INVALID');
  });

  it('rejects text exported as glyph shapes', () => {
    const lottie = { ...lottieFixture(), chars: [{ ch: 'W', data: {} }] };
    const result = findTemplateSlots(lottie);
    expect(result.ok ? undefined : result.error).toMatchObject({
      code: 'TEMPLATE_GLYPHS_EMBEDDED',
      hint: expect.stringContaining('glyphs') as unknown,
    });
  });

  it('allows an empty chars list', () => {
    expect(errorCode({ ...lottieFixture(), chars: [] })).toBeUndefined();
  });

  it('rejects a slot: layer that is not a text layer', () => {
    const lottie = lottieFixture();
    lottie.layers = [{ ty: 4, nm: 'slot:hero', shapes: [] }];
    expect(errorCode(lottie)).toBe('TEMPLATE_INVALID');
  });

  it('rejects a slot name with capitals or spaces', () => {
    const lottie = lottieFixture();
    lottie.layers = [{ ty: 5, nm: 'slot:Hero Word', t: { d: { k: [] } } }];
    expect(errorCode(lottie)).toBe('TEMPLATE_INVALID');
  });
});
