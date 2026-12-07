import { describe, expect, it } from 'vitest';
import { cueAnchorRules, slotBaseline } from './slot-baseline.js';

function textLayer(position: unknown, size = 280, font = 'Anton-Regular') {
  return {
    ty: 5,
    nm: 'slot:hero',
    ks: { p: position },
    t: { d: { k: [{ t: 0, s: { t: 'WORD', f: font, s: size } }] } },
  };
}

function template(layer: unknown, ascent?: number) {
  return {
    w: 1080,
    h: 1920,
    layers: [{ ty: 0, nm: 'group', refId: 'comp' }],
    assets: [{ id: 'comp', layers: [layer] }],
    fonts: { list: [{ fName: 'Anton-Regular', ...(ascent === undefined ? {} : { ascent }) }] },
  };
}

describe('slotBaseline', () => {
  it("reads a fixed position's y and the font ascent as a share of the size", () => {
    const lottie = template(textLayer({ a: 0, k: [540, 620, 0] }), 75);
    expect(slotBaseline(lottie, 'hero')).toEqual({ baselineY: 620, ascentPx: 210 });
  });

  it('takes the first keyframe of an animated position', () => {
    const position = {
      a: 1,
      k: [
        { t: 0, s: [540, 700, 0] },
        { t: 10, s: [540, 600, 0] },
      ],
    };
    expect(slotBaseline(template(textLayer(position), 75), 'hero')?.baselineY).toBe(700);
  });

  it('counts the whole size above the baseline when the font has no ascent', () => {
    expect(slotBaseline(template(textLayer({ a: 0, k: [540, 620] })), 'hero')?.ascentPx).toBe(280);
  });

  it('is undefined for a missing layer or an unreadable position', () => {
    const lottie = template(textLayer({ a: 0, k: [540, 620] }), 75);
    expect(slotBaseline(lottie, 'title')).toBeUndefined();
    expect(slotBaseline(template(textLayer({ s: true })), 'hero')).toBeUndefined();
  });
});

describe('cueAnchorRules', () => {
  const lottie = template(textLayer({ a: 0, k: [540, 620, 0] }), 75);
  const base = { binder: 'anchored-text', slot: 'featured', textLayer: 'hero' };

  it('has no rule for a slot without placement', () => {
    expect(cueAnchorRules([base], lottie)).toEqual({ ok: true, value: [] });
  });

  it('pairs a placed slot with its baseline', () => {
    const configs = [{ ...base, placement: { to: 'head' as const, overlapPx: 60 } }];
    expect(cueAnchorRules(configs, lottie)).toEqual({
      ok: true,
      value: [{ slot: 'featured', overlapPx: 60, baselineY: 620, ascentPx: 210 }],
    });
  });

  it('fails TEMPLATE_INVALID when the placed text layer has no readable position', () => {
    const configs = [{ ...base, placement: { to: 'head' as const, overlapPx: 60 } }];
    const result = cueAnchorRules(configs, template(textLayer({ s: true })));
    expect(result.ok ? undefined : result.error.code).toBe('TEMPLATE_INVALID');
  });
});
