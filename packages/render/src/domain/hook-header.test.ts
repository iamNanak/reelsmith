import { describe, expect, it } from 'vitest';
import { countWidth, type HookCount } from './hook-count.js';
import {
  fitHookHeader,
  headerHeight,
  headerInFrame,
  layoutHookHeader,
  type HeaderInput,
} from './hook-header.js';

/** Image 240 + gap 24, number plate 150 + 2 × 12 + gap 24: 462 design px at scale 1. */
const FULL = 462;
const SAFE_TOP = 0;

function input(patch: Partial<HeaderInput> = {}): HeaderInput {
  return {
    image: true,
    count: true,
    textTopY: 1000,
    safeTop: SAFE_TOP,
    centreX: 540,
    maxWidth: 820,
    minTextPx: 77,
    ...patch,
  };
}

describe('layoutHookHeader', () => {
  it('image and count stack above the text, image highest', () => {
    const layout = layoutHookHeader(input());
    const image = layout?.image;
    const number = layout?.number;
    expect(image).toBeDefined();
    expect(number).toBeDefined();
    if (image === undefined || number === undefined) return;
    expect(number.top + number.height).toBe(1000 - 24);
    expect(number.height).toBe(150 + 2 * 12);
    expect(number.fontPx).toBe(150);
    expect(image.y + image.height).toBe(number.top - 24);
    expect(image).toEqual({ x: 540 - 120, y: 1000 - FULL, width: 240, height: 240 });
    expect(layout?.top).toBe(1000 - FULL);
  });

  it('sits the image straight above the text without a count', () => {
    const layout = layoutHookHeader(input({ count: false }));
    expect(layout?.number).toBeUndefined();
    expect(layout?.image?.y).toBe(1000 - 24 - 240);
  });

  it('is undefined when neither is set', () => {
    expect(layoutHookHeader(input({ image: false, count: false }))).toBeUndefined();
  });

  it('scales every size and gap', () => {
    const layout = layoutHookHeader({ ...input(), scale: 0.5 });
    expect(layout?.top).toBe(1000 - FULL / 2);
    expect(layout?.number?.fontPx).toBe(75);
    expect(layout?.image?.width).toBe(120);
  });

  it('needs 462 px for both, 198 for the count alone, 264 for the image alone', () => {
    expect(headerHeight({ image: true, count: true })).toBe(FULL);
    expect(headerHeight({ image: false, count: true })).toBe(198);
    expect(headerHeight({ image: true, count: false })).toBe(264);
    expect(headerHeight({ image: false, count: false })).toBe(0);
  });
});

describe('fitHookHeader', () => {
  it('keeps everything at scale 1 when there is room', () => {
    const fit = fitHookHeader(input());
    expect(fit.layout?.scale).toBe(1);
    expect(fit.issues).toEqual([]);
  });

  it('shrinks before dropping', () => {
    const fit = fitHookHeader(input({ textTopY: SAFE_TOP + FULL * 0.8 }));
    expect(fit.layout?.scale).toBeCloseTo(0.8, 10);
    expect(fit.layout?.image).toBeDefined();
    expect(fit.layout?.number).toBeDefined();
    expect(fit.layout?.top).toBeCloseTo(SAFE_TOP, 6);
    expect(fit.issues).toEqual([]);
  });

  it('three lines + image + count: image dropped, HOOK_HEADER_DROPPED', () => {
    const fit = fitHookHeader(input({ textTopY: SAFE_TOP + 200 }));
    expect(fit.layout?.image).toBeUndefined();
    expect(fit.layout?.number).toBeDefined();
    expect(fit.layout?.scale).toBe(1);
    expect(fit.issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'HOOK_HEADER_DROPPED',
        path: 'style.slots.hook.image',
        hint: 'Use a shorter hook (fewer lines) to keep the picture.',
      }),
    ]);
  });

  it('drops the number too when it alone does not fit at 0.6', () => {
    const fit = fitHookHeader(input({ textTopY: SAFE_TOP + 100 }));
    expect(fit.layout).toBeUndefined();
    expect(fit.issues.map((issue) => issue.path)).toEqual([
      'style.slots.hook.image',
      'style.slots.hook.count',
    ]);
    expect(fit.issues.every((issue) => issue.code === 'HOOK_HEADER_DROPPED')).toBe(true);
  });

  it('drops a lone image below 0.6 with one warning', () => {
    const fit = fitHookHeader(input({ count: false, textTopY: SAFE_TOP + 100 }));
    expect(fit.layout).toBeUndefined();
    expect(fit.issues.map((issue) => issue.path)).toEqual(['style.slots.hook.image']);
  });

  it('is empty with neither part', () => {
    expect(fitHookHeader(input({ image: false, count: false }))).toEqual({ issues: [] });
  });
});

describe('headerInFrame', () => {
  it('scales design px by designScale and moves by the design origin', () => {
    const layout = layoutHookHeader(input());
    if (layout === undefined) throw new Error('no layout');
    const frame = headerInFrame(layout, { origin: { x: 10, y: 20 }, scale: 0.5 });
    expect(frame.image).toEqual({ x: 10 + 210, y: 20 + 269, width: 120, height: 120 });
    expect(frame.number?.fontPx).toBe(75);
    expect(frame.number?.padX).toBe(10);
    expect(frame.centreX).toBe(10 + 270);
    expect(frame.maxWidth).toBe(410);
  });
});

describe('fitHookHeader never draws the number under the minimum text size', () => {
  /** 0.5 px per char per font px. */
  const measure = (text: string, fontPx: number): number => text.length * fontPx * 0.5;
  const wide: HookCount = {
    from: 0,
    to: 999999999999,
    prefix: 'Rs ',
    suffix: ' views',
    grouping: 'indian',
  };
  const numberWidth = (fontPx: number): number => countWidth(wide, measure, fontPx);

  it('drops a number too wide for the card at a readable size, one warning', () => {
    const fit = fitHookHeader(input({ numberWidth }));
    expect(fit.layout?.number).toBeUndefined();
    expect(fit.layout?.image).toBeDefined();
    expect(fit.layout?.scale).toBe(1);
    expect(fit.issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'HOOK_HEADER_DROPPED',
        path: 'style.slots.hook.count',
        hint: 'The number is too wide for the card; use fewer digits or a shorter prefix/suffix.',
      }),
    ]);
  });

  it('keeps a number that only needs a little shrinking', () => {
    const short: HookCount = { from: 0, to: 7271947, prefix: '₹', grouping: 'indian' };
    const width = (fontPx: number): number => countWidth(short, measure, fontPx);
    const fit = fitHookHeader(input({ numberWidth: width }));
    expect(fit.layout?.number?.minFontPx).toBe(77);
    expect(fit.issues).toEqual([]);
  });

  it('shrinks no further than minTextPx allows, then drops the number', () => {
    // Room for 0.65 of the count alone: over 0.6, but 150 × 0.65 = 97.5 is under a 100 px floor.
    const fit = fitHookHeader(
      input({ image: false, textTopY: SAFE_TOP + 198 * 0.65, minTextPx: 100 }),
    );
    expect(fit.layout).toBeUndefined();
    expect(fit.issues.map((issue) => issue.path)).toEqual(['style.slots.hook.count']);
    const roomy = fitHookHeader(input({ image: false, textTopY: SAFE_TOP + 198 * 0.7 }));
    expect(roomy.layout?.number?.fontPx).toBeCloseTo(105, 6);
  });
});
