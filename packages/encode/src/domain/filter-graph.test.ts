import { describe, expect, it } from 'vitest';
import { escapeGraphText, escapeOptionValue, filter, FilterGraphBuilder } from './filter-graph.js';

describe('escaping', () => {
  it('escapes option-level specials', () => {
    expect(escapeOptionValue("a:b'c\\d")).toBe("a\\:b\\'c\\\\d");
  });

  it('escapes graph-level specials', () => {
    expect(escapeGraphText('between(n,1,2)[x];y')).toBe('between(n\\,1\\,2)\\[x\\]\\;y');
  });
});

describe('filter', () => {
  it('rejects filter names that are not plain identifiers', () => {
    expect(() => filter('scale;crop')).toThrow(/filter name/);
  });

  it('rejects option keys that are not plain identifiers', () => {
    expect(() => filter('scale', { 'w=1:h': 2 })).toThrow(/option key/);
  });
});

describe('FilterGraphBuilder', () => {
  it('renders chains with labels, named and positional options, escaped once', () => {
    const graph = new FilterGraphBuilder();
    const cut = graph.label('cut');
    graph
      .chain({
        inputs: ['0:v:0'],
        filters: [
          filter('select', ['between(n,0,59)+between(n,90,149)']),
          filter('setpts', ['N/(30000/1001)/TB']),
          filter('scale', { w: 1080, h: 1920, flags: 'lanczos' }),
        ],
        outputs: [cut],
      })
      .chain({
        inputs: [cut],
        filters: [filter('drawtext', { text: "it's 10:30, ok" }), filter('null')],
        outputs: ['v'],
      })
      .chain({ filters: [filter('anullsrc', { r: 48000, cl: 'stereo' })], outputs: ['a'] });

    expect(graph.build()).toBe(
      '[0:v:0]select=between(n\\,0\\,59)+between(n\\,90\\,149),setpts=N/(30000/1001)/TB,' +
        'scale=w=1080:h=1920:flags=lanczos[cut0];' +
        "[cut0]drawtext=text=it\\\\\\'s 10\\\\:30\\, ok,null[v];" +
        'anullsrc=r=48000:cl=stereo[a]',
    );
  });

  it('formats fractional numbers without float noise', () => {
    const graph = new FilterGraphBuilder();
    graph.chain({
      inputs: ['a'],
      filters: [filter('volume', { volume: 0.1 + 0.2 }), filter('afade', { d: 0.01 })],
      outputs: ['b'],
    });
    expect(graph.build()).toBe('[a]volume=volume=0.3,afade=d=0.01[b]');
  });

  it('hands out unique labels', () => {
    const graph = new FilterGraphBuilder();
    expect([graph.label('s'), graph.label('s'), graph.label('t')]).toEqual(['s0', 's1', 't2']);
  });

  it('rejects labels with special characters', () => {
    const graph = new FilterGraphBuilder();
    expect(() => graph.chain({ inputs: ['a]b'], filters: [filter('null')] })).toThrow(/label/);
  });

  it('rejects an empty chain', () => {
    expect(() => new FilterGraphBuilder().chain({ filters: [] })).toThrow(/at least one/);
  });
});
