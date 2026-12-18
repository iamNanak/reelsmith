import { describe, expect, it } from 'vitest';
import type { DisplayImage, DisplayRect, DisplayText } from '../ports/visual-frames.port.js';
import { formatCount, type HookCount } from './hook-count.js';
import { layoutHookHeader } from './hook-header.js';
import {
  HEADER_FADE_MS,
  headerExit,
  hookHeaderFrame,
  popScale,
  type HeaderFrameInput,
} from './hook-header-frame.js';

const COUNT: HookCount = { from: 0, to: 7271947, prefix: '₹', grouping: 'indian' };
const layout = layoutHookHeader({
  image: true,
  count: true,
  textTopY: 1000,
  safeTop: 0,
  centreX: 540,
  maxWidth: 820,
  minTextPx: 77,
});
if (layout === undefined) throw new Error('no layout');
const LAYOUT = layout;

/** 0.5 px per char per font px: easy widths to check. */
const measure = (text: string, fontPx: number): number => text.length * fontPx * 0.5;

function frame(localMs: number, patch: Partial<HeaderFrameInput> = {}) {
  return hookHeaderFrame({
    header: { layout: LAYOUT, exit: { fromMs: 2800, toMs: 3300 } },
    cue: {
      image: { kind: 'emoji', code: '1f525' },
      count: COUNT,
      colors: { plate: '#111111', text: '#FFFFFF', accent: '#C6FF3D' },
    },
    localMs,
    measure,
    font: { family: 'Anton', weight: 400 },
    ...patch,
  });
}

function parts(localMs: number, patch: Partial<HeaderFrameInput> = {}) {
  const { items } = frame(localMs, patch);
  return {
    image: items.find((item): item is DisplayImage => item.kind === 'image'),
    plate: items.find((item): item is DisplayRect => item.kind === 'rect'),
    text: items.find((item): item is DisplayText => item.kind === 'text'),
  };
}

describe('popScale', () => {
  it('pop scale ≤ 1.12 at every 10 ms sample', () => {
    for (let ms = 0; ms <= 400; ms += 10) {
      const scale = parts(ms).image?.transform?.scale ?? 1;
      expect(scale).toBeLessThanOrEqual(1.12);
      expect(scale).toBeGreaterThanOrEqual(0);
    }
  });

  it('starts at 0, overshoots, ends at exactly 1', () => {
    expect(popScale(0)).toBe(0);
    expect(popScale(1)).toBe(1);
    const peak = Math.max(...Array.from({ length: 101 }, (_, i) => popScale(i / 100)));
    expect(peak).toBeGreaterThan(1);
  });
});

describe('hookHeaderFrame', () => {
  it('draws the image, then the plate, then the number', () => {
    expect(frame(500).items.map((item) => item.kind)).toEqual(['image', 'rect', 'text']);
  });

  it('refers to an emoji as emoji:<code> and a file by its path', () => {
    expect(parts(500).image?.ref).toBe('emoji:1f525');
    const file = { kind: 'file', path: '/pics/a.png' } as const;
    const cue = { image: file, colors: {} };
    expect(parts(500, { cue }).image?.ref).toBe('/pics/a.png');
  });

  it('pops the image about its centre, settled from 350 ms', () => {
    const image = parts(100).image;
    expect(image?.transform).toEqual(
      expect.objectContaining({ originX: 540, originY: 1000 - 462 + 120 }),
    );
    expect(parts(350).image?.transform).toBeUndefined();
  });

  it('number never passes to; frame at hook end shows the final string', () => {
    const final = formatCount(COUNT.to, COUNT);
    let last = -Infinity;
    for (let ms = 0; ms <= 3290; ms += 10) {
      const text = parts(ms).text?.text ?? '';
      const value = Number(text.replace(/[^0-9]/gu, ''));
      expect(value).toBeLessThanOrEqual(COUNT.to);
      expect(value).toBeGreaterThanOrEqual(last);
      last = value;
    }
    expect(parts(1300).text?.text).toBe(final);
    expect(parts(3290).text?.text).toBe(final);
    expect(parts(0).text?.text).toBe(formatCount(COUNT.from, COUNT));
  });

  it('keeps the plate width fixed while counting (measured at the final string)', () => {
    const widths = [0, 200, 700, 1300].map((ms) => parts(ms).plate?.width);
    const final = formatCount(COUNT.to, COUNT);
    expect(new Set(widths).size).toBe(1);
    expect(widths[0]).toBe(measure(final, 150) + 2 * 20);
  });

  it('colours the plate with plate and the number with accent, else text', () => {
    expect(parts(500).plate?.fill).toBe('#111111');
    expect(parts(500).text?.color).toBe('#C6FF3D');
    const cue = { count: COUNT, colors: { plate: '#FFFFFF', text: '#111111' } };
    expect(parts(500, { cue }).text?.color).toBe('#111111');
  });

  it('fades the number and plate in over the first 150 ms', () => {
    expect(parts(0).text?.opacity).toBe(0);
    expect(parts(75).plate?.opacity).toBeCloseTo(0.5, 6);
    expect(parts(150).text?.opacity).toBe(1);
  });

  it('fades every part out with the hook exit', () => {
    const middle = parts(3050);
    for (const item of [middle.image, middle.plate, middle.text]) {
      expect(item?.opacity).toBeCloseTo(0.5, 6);
    }
    expect(frame(3300).items).toEqual([]);
  });

  it('shrinks a number too wide for the safe box', () => {
    const wide: HookCount = { from: 0, to: 999_999_999, grouping: 'western' };
    const { plate, text } = parts(1300, { cue: { count: wide, colors: {} } });
    expect(plate?.width).toBeCloseTo(820, 6);
    expect(text?.font.sizePx).toBeLessThan(150);
    expect(text?.font.sizePx).toBeGreaterThanOrEqual(77);
  });

  it('draws no number rather than one under the minimum text size', () => {
    const wide: HookCount = {
      from: 0,
      to: 999_999_999_999,
      prefix: 'Rs ',
      suffix: ' views',
      grouping: 'indian',
    };
    const { image, plate, text } = parts(1300, { cue: { count: wide, colors: {} } });
    expect([plate, text]).toEqual([undefined, undefined]);
    expect(image).toBeUndefined();
    expect(frame(1300, { cue: { count: wide, colors: {} } }).items).toEqual([]);
  });
});

describe('headerExit', () => {
  const schedule = { visibleFromMs: 1000, visibleToMs: 4300, anchorEndMs: 3800, endMs: 4300 };

  it('uses the hook schedule exit, in ms since the hook shows', () => {
    expect(headerExit(schedule)).toEqual({ fromMs: 2800, toMs: 3300 });
  });

  it('ends with the visible range when it is cut early', () => {
    expect(headerExit({ ...schedule, visibleToMs: 4000 })).toEqual({ fromMs: 2800, toMs: 3000 });
  });

  it('falls back to the last 200 ms without an exit phase', () => {
    const noOut = { ...schedule, anchorEndMs: 4300 };
    expect(headerExit(noOut)).toEqual({ fromMs: 3300 - HEADER_FADE_MS, toMs: 3300 });
    expect(HEADER_FADE_MS).toBe(200);
  });
});
