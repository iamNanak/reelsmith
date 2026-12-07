import { describe, expect, it } from 'vitest';
import { escapeGraphText, escapeOptionValue, FilterGraphBuilder } from './filter-graph.js';
import { buildGrade, isVisibleGrade, rgbToOutputFilters, yuvToRgbFilters } from './grade-chain.js';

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
});
