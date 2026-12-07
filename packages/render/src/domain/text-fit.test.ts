import { describe, expect, it } from 'vitest';
import { lottieFixture } from '../../test/fixtures/lottie-fixture.js';
import { injectSlots } from './lottie-inject.js';
import { isObject, objectsIn, type JsonObject } from './lottie-json.js';
import { fitFloor, fitSlotText, planFit, type MeasureCueText } from './text-fit.js';
import { graphemeCount } from './scripts.js';

/** Fake shaping: every grapheme is 0.5 × size wide; a Devanagari font is twice as wide. */
const measure: MeasureCueText = ({ text, fontName, sizePx }) =>
  graphemeCount(text) * sizePx * (fontName === 'reelsmith-devanagari' ? 1 : 0.5);

/** The fixture's hero documents (300 px then 320 px), filled with `hero`. */
function filled(hero: string, patch: JsonObject = {}): unknown {
  const template = lottieFixture();
  for (const doc of docs(template)) Object.assign(doc, { lh: 360 }, patch);
  const result = injectSlots(template, { texts: { hero }, colors: {} });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function docs(lottie: unknown): JsonObject[] {
  const assets = isObject(lottie) ? objectsIn(lottie.assets) : [];
  const layers = assets.flatMap((asset) => objectsIn(asset.layers));
  return layers.flatMap((layer) => {
    const d = isObject(layer.t) && isObject(layer.t.d) ? layer.t.d : undefined;
    return objectsIn(d?.k).flatMap((keyframe) => (isObject(keyframe.s) ? [keyframe.s] : []));
  });
}

const rules = { hero: { fitWidthPx: 900 } };

function sizes(lottie: unknown) {
  return docs(lottie).map((doc) => [doc.s, doc.lh]);
}

describe('fitFloor', () => {
  it('defaults to half the designed size, never below 77 px or above the designed size', () => {
    const nineSixteen = { minTextPx: 77 };
    expect(fitFloor(300, nineSixteen)).toBe(150);
    expect(fitFloor(120, nineSixteen)).toBe(77);
    expect(fitFloor(300, { ...nineSixteen, minSizePx: 60 })).toBe(77);
    expect(fitFloor(300, { ...nineSixteen, minSizePx: 200 })).toBe(200);
    expect(fitFloor(70, nineSixteen)).toBe(70);
    // A 4:5 design (1080 × 1350) has a 54 px readable minimum.
    expect(fitFloor(100, { minTextPx: 54 })).toBe(54);
  });
});

describe('planFit', () => {
  it('keeps a size that fits and steps down while shaping still overflows', () => {
    const linear = (size: number) => size * 5;
    expect(planFit({ designedPx: 100, boxPx: 600, floorPx: 50, widthAt: linear })).toEqual({
      sizePx: 100,
      overflow: false,
    });
    // Not linear: the scaled guess (59.4) is still too wide, so it steps down to 58.4.
    const kerned = (size: number) => size * 10 + (size > 58.5 ? 10 : 0);
    const plan = planFit({ designedPx: 100, boxPx: 600, floorPx: 50, widthAt: kerned });
    expect(plan.sizePx).toBeCloseTo(58.4, 6);
    expect(plan.overflow).toBe(false);
  });
});

describe('fitSlotText', () => {
  it('leaves a short word unchanged', () => {
    const lottie = filled('store');
    expect(fitSlotText(lottie, { rules, measure, minTextPx: 77 })).toEqual({
      lottie,
      overflows: [],
    });
  });

  it('shrinks s and lh by the same factor, never position, motion or colour', () => {
    const lottie = filled('collaboration');
    const result = fitSlotText(lottie, { rules, measure, minTextPx: 77 });
    // 13 graphemes × 0.5 × 300 = 1950 px → 900 / 1950 of 300 px = 138.46, floor 150.
    // 320 px: floor 160 → still too wide at both floors.
    expect(sizes(result.lottie)).toEqual([
      [150, 180],
      [160, 180],
    ]);
    // One warning per slot text, at the first document's floor.
    expect(result.overflows).toEqual([{ layer: 'hero', text: 'collaboration', sizePx: 150 }]);
    const strip = (value: unknown) => JSON.stringify(value).replace(/"(s|lh)":[\d.]+/g, '');
    expect(strip(result.lottie)).toBe(strip(lottie));
  });

  it('fits within the box above the floor', () => {
    const result = fitSlotText(filled('collabor'), { rules, measure, minTextPx: 77 });
    // 8 × 0.5 × 300 = 1200 px → 225 px; 8 × 0.5 × 320 = 1280 → 225 px.
    expect(sizes(result.lottie)).toEqual([
      [225, 270],
      [225, 253.125],
    ]);
    expect(result.overflows).toEqual([]);
  });

  it('measures all-caps text (ca: 1) upper-cased, as Skottie draws it; other ca values as written', () => {
    const seen: string[] = [];
    const spy: MeasureCueText = (request) => {
      seen.push(request.text);
      return measure(request);
    };
    fitSlotText(filled('straße', { ca: 1 }), { rules, measure: spy, minTextPx: 77 });
    fitSlotText(filled('store', { ca: 0 }), { rules, measure: spy, minTextPx: 77 });
    expect(new Set(seen)).toEqual(new Set(['STRASSE', 'store']));
  });

  it('uses the widest line of multi-line text', () => {
    const result = fitSlotText(filled('ab\rcollabor'), { rules, measure, minTextPx: 77 });
    expect(sizes(result.lottie)[0]?.[0]).toBe(225);
  });

  it('measures in the font the document names (a Devanagari fallback font)', () => {
    const lottie = filled('नमस्ते', { f: 'reelsmith-devanagari' });
    // 3 graphemes × 1 × 300 = 900 px fits; the Latin rate would have said 450.
    expect(sizes(fitSlotText(lottie, { rules, measure, minTextPx: 77 }).lottie)[0]?.[0]).toBe(300);
    const wider = fitSlotText(lottie, {
      rules: { hero: { fitWidthPx: 600 } },
      measure,
      minTextPx: 77,
    });
    expect(sizes(wider.lottie)[0]?.[0]).toBe(200);
  });

  it('uses box text width sz[0] before fitWidthPx, and fits words, not lines', () => {
    const lottie = filled('one two collabor', { sz: [600, 400] });
    const result = fitSlotText(lottie, { rules, measure, minTextPx: 77 });
    // The widest word "collabor" (8) must fit 600: 150 px, the floor of 300.
    expect(sizes(result.lottie)[0]?.[0]).toBe(150);
  });

  it('does nothing without a box', () => {
    const lottie = filled('collaboration');
    expect(fitSlotText(lottie, { rules: {}, measure, minTextPx: 77 }).lottie).toEqual(lottie);
  });

  it('never grows text', () => {
    const lottie = filled('a');
    expect(sizes(fitSlotText(lottie, { rules, measure, minTextPx: 77 }).lottie)).toEqual(
      sizes(lottie),
    );
  });
});
