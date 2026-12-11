import { describe, expect, it } from 'vitest';
import { escapeGraphText, escapeOptionValue, FilterGraphBuilder } from './filter-graph.js';
import { buildGrade, isVisibleGrade, rgbToOutputFilters, yuvToRgbFilters } from './grade-chain.js';
import { shiftLutRanges } from './grade-ranges.js';

const render = (filters: ReturnType<typeof yuvToRgbFilters>): string =>
  new FilterGraphBuilder().chain({ filters }).build();

describe('grade chain', () => {
  it('a grade at strength 0 (or none) is not visible', () => {
    expect(isVisibleGrade(undefined)).toBe(false);
    expect(isVisibleGrade({ lutPath: '/l/warm.cube', strength: 0 })).toBe(false);
    expect(isVisibleGrade({ lutPath: '/l/warm.cube', strength: 0.1 })).toBe(true);
  });

  it('converts to planar RGB with the BT.709 matrix and back', () => {
    expect(render(yuvToRgbFilters())).toBe('scale=in_color_matrix=bt709,format=gbrp');
    expect(render(rgbToOutputFilters('yuv420p'))).toBe(
      'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    );
    expect(render(rgbToOutputFilters('rgba'))).toBe('format=rgba');
  });

  it('full strength is a single tetrahedral lut3d', () => {
    const graph = new FilterGraphBuilder();
    const out = buildGrade(graph, 'rgb', { lutPath: '/l/warm.cube', strength: 1 });
    expect(out).toBe('graded0');
    expect(graph.build()).toBe('[rgb]lut3d=file=/l/warm.cube:interp=tetrahedral[graded0]');
  });

  it('partial strength blends the graded copy over the source by opacity', () => {
    const graph = new FilterGraphBuilder();
    const out = buildGrade(graph, 'rgb', { lutPath: '/l/warm.cube', strength: 0.35 });
    expect(graph.build()).toBe(
      '[rgb]split=2[src1][tograde2];' +
        '[tograde2]lut3d=file=/l/warm.cube:interp=tetrahedral[lut3];' +
        `[lut3][src1]blend=all_mode=normal:all_opacity=0.35[${out}]`,
    );
  });

  it('escapes LUT paths through the builder (never by hand)', () => {
    const graph = new FilterGraphBuilder();
    const lutPath = "/Users/a b/it's:x.cube";
    buildGrade(graph, 'rgb', { lutPath, strength: 1 });
    const options = `file=${escapeOptionValue(lutPath)}:interp=tetrahedral`;
    expect(graph.build()).toBe(`[rgb]lut3d=${escapeGraphText(options)}[graded0]`);
    expect(graph.build()).not.toContain("it's");
  });

  it('ranges are visible even when the base strength is 0', () => {
    const range = {
      lutPath: '/l/c.cube',
      strength: 1,
      fadeInFrom: 0,
      fullFrom: 0,
      fullTo: 5,
      endBefore: 5,
    };
    expect(isVisibleGrade({ lutPath: '/l/n.cube', strength: 0, ranges: [range] })).toBe(true);
  });

  it('lays a range over the base: lut3d, strength alpha, fades and overlay in frames', () => {
    const graph = new FilterGraphBuilder();
    const out = buildGrade(graph, 'rgb', {
      lutPath: '/l/warm.cube',
      strength: 1,
      ranges: [
        {
          lutPath: '/l/c.cube',
          strength: 0.5,
          fadeInFrom: 10,
          fullFrom: 22,
          fullTo: 40,
          endBefore: 52,
        },
      ],
    });
    const win = 'between(n\\,10\\,51)';
    expect(out).toBe('rangeout4');
    expect(graph.build()).toBe(
      '[rgb]lut3d=file=/l/warm.cube:interp=tetrahedral[graded0];' +
        '[graded0]split=2[keep1][tograde2];' +
        `[tograde2]format=gbrap,lut3d=file=/l/c.cube:interp=tetrahedral:enable=${win},` +
        'colorchannelmixer=aa=0.5,fade=t=in:s=10:n=12:alpha=1,fade=t=out:s=40:n=12:alpha=1[ranged3];' +
        `[keep1][ranged3]overlay=format=gbrp:enable=${win}[rangeout4]`,
    );
  });

  it('a range with no room to fade gets no fade filters; base 0 starts from the input', () => {
    const graph = new FilterGraphBuilder();
    buildGrade(graph, 'rgb', {
      lutPath: '/l/n.cube',
      strength: 0,
      ranges: [
        { lutPath: '/l/c.cube', strength: 1, fadeInFrom: 0, fullFrom: 0, fullTo: 9, endBefore: 9 },
      ],
    });
    expect(graph.build()).toMatch(/^\[rgb\]split=2/);
    expect(graph.build()).not.toContain('fade=');
  });
});

describe('shiftLutRanges', () => {
  const range = {
    lutPath: '/l.cube',
    strength: 0.8,
    fadeInFrom: 100,
    fullFrom: 110,
    fullTo: 200,
    endBefore: 215,
  };

  it('moves every frame back and keeps a range still showing', () => {
    expect(shiftLutRanges([range], 150)).toEqual([
      { ...range, fadeInFrom: -50, fullFrom: -40, fullTo: 50, endBefore: 65 },
    ]);
  });

  it('a range whose fade-in is behind the window emits only its fade-out', () => {
    const graph = new FilterGraphBuilder();
    buildGrade(graph, 'rgb', {
      lutPath: '/l/n.cube',
      strength: 0,
      ranges: shiftLutRanges([range], 150),
    });
    const fades = graph.build().match(/fade=[^,[]*/g);
    expect(fades).toEqual(['fade=t=out:s=50:n=15:alpha=1']);
  });

  it('drops a range that ended before the window', () => {
    expect(shiftLutRanges([range], 215)).toEqual([]);
  });
});
