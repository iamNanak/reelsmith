import { describe, expect, it } from 'vitest';
import { edgeChokeFilter, edgeChokeLevel, ONNX_EDGE_CHOKE, type EdgeChoke } from './edge-choke.js';

const values = Array.from({ length: 256 }, (_, value) => value);
const chokeOf = (value: number) => edgeChokeLevel(value, ONNX_EDGE_CHOKE);

/** Alpha of a soft edge: a linear ramp from 0 to 255 over `width` pixels, then solid. */
const ramp = (width: number) =>
  Array.from({ length: width + 4 }, (_, x) => Math.min(255, Math.round((x * 255) / width)));
const contour = (alpha: readonly number[]) => alpha.findIndex((a) => a >= 128);
/** Total alpha on the pixels before `end` (outside the edge: the fringe that shows). */
const alphaBefore = (alpha: readonly number[], end: number) =>
  alpha.slice(0, end).reduce((sum, a) => sum + a / 255, 0);
const softPixels = (alpha: readonly number[]) => alpha.filter((a) => a > 0 && a < 255).length;

describe('edgeChokeLevel', () => {
  it.each([
    [0, 0],
    [80, 0],
    [81, 3],
    [128, 128],
    [175, 252],
    [176, 255],
    [255, 255],
  ])('maps %i to %i with the ONNX choke', (value, choked) => {
    expect(chokeOf(value)).toBe(choked);
  });

  it('keeps background at 0 and the person at 255, and never reorders values', () => {
    const choked = values.map(chokeOf);
    expect(choked[0]).toBe(0);
    expect(choked[255]).toBe(255);
    choked.forEach((value, i) => {
      expect(value).toBeGreaterThanOrEqual(choked[i - 1] ?? 0);
    });
  });

  it('leaves the half-alpha contour where it was', () => {
    for (const width of [4, 8, 16]) {
      const edge = ramp(width);
      expect(contour(edge.map(chokeOf))).toBe(contour(edge));
    }
  });

  it('clears the faint outer tail of a soft edge', () => {
    for (const width of [4, 8, 16]) {
      const edge = ramp(width);
      const before = alphaBefore(edge, contour(edge));
      expect(alphaBefore(edge.map(chokeOf), contour(edge))).toBeLessThan(before / 3);
    }
  });

  it('keeps a feather of at least one pixel on an edge as soft as a scaled-up ONNX mask', () => {
    for (const width of [4, 8, 16]) {
      const soft = softPixels(ramp(width).map(chokeOf));
      expect(soft).toBeGreaterThanOrEqual(1);
      expect(soft).toBeLessThan(width);
    }
  });

  it('leaves a hard edge hard', () => {
    expect([0, 0, 255, 255].map(chokeOf)).toEqual([0, 0, 255, 255]);
  });

  it.each<EdgeChoke>([
    { low: 128, high: 128 },
    { low: 200, high: 100 },
    { low: -1, high: 100 },
    { low: 10, high: 256 },
    { low: 10.5, high: 100 },
  ])('rejects a choke that is not 0 <= low < high <= 255 (%o)', (choke) => {
    expect(() => edgeChokeLevel(0, choke)).toThrow(RangeError);
    expect(() => edgeChokeFilter(choke)).toThrow(RangeError);
  });
});

describe('edgeChokeFilter', () => {
  it('is an ffmpeg lut over the same curve, commas escaped for a filter chain', () => {
    expect(edgeChokeFilter(ONNX_EDGE_CHOKE)).toBe('lut=y=clip(round((val-80)*255/96)\\,0\\,255)');
    expect(edgeChokeFilter({ low: 0, high: 255 })).toBe(
      'lut=y=clip(round((val-0)*255/255)\\,0\\,255)',
    );
  });

  it('with low 0 and high 255 maps every value to itself', () => {
    expect(values.map((v) => edgeChokeLevel(v, { low: 0, high: 255 }))).toEqual(values);
  });
});
