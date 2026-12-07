import { describe, expect, it } from 'vitest';
import { FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpan } from './frame-spans.js';
import { buildSilence, buildSpeechChain } from './speech-chain.js';

function span(sourceStartSample: number, sampleCount: number): FrameSpan {
  return { startFrame: 0, endFrame: 1, outputStartFrame: 0, sourceStartSample, sampleCount };
}

describe('buildSpeechChain', () => {
  it('cuts each span by sample and fades 10 ms on both sides of every join', () => {
    const graph = new FilterGraphBuilder();
    const out = buildSpeechChain(graph, {
      input: '0:a:0',
      spans: [span(0, 96_096), span(144_144, 96_096), span(300_000, 48_000)],
      sampleRate: 48_000,
    });
    expect(out).toBe('speech6');
    expect(graph.build().split(';')).toEqual([
      '[0:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asplit=3[sp0][sp1][sp2]',
      '[sp0]atrim=start_sample=0:end_sample=96096,asetpts=PTS-STARTPTS,apad=whole_len=96096,' +
        'afade=t=out:start_sample=95616:nb_samples=480[cut3]',
      '[sp1]atrim=start_sample=144144:end_sample=240240,asetpts=PTS-STARTPTS,apad=whole_len=96096,' +
        'afade=t=in:start_sample=0:nb_samples=480,' +
        'afade=t=out:start_sample=95616:nb_samples=480[cut4]',
      '[sp2]atrim=start_sample=300000:end_sample=348000,asetpts=PTS-STARTPTS,apad=whole_len=48000,' +
        'afade=t=in:start_sample=0:nb_samples=480[cut5]',
      '[cut3][cut4][cut5]concat=n=3:v=0:a=1[speech6]',
    ]);
  });
});

describe('buildSpeechChain labels', () => {
  it('gives every branch its own label and concats them in order', () => {
    const graph = new FilterGraphBuilder();
    buildSpeechChain(graph, {
      input: '0:a:0',
      spans: [span(0, 1000), span(5000, 1000)],
      sampleRate: 48_000,
    });
    const text = graph.build();
    expect(text).toContain('asplit=2[sp0][sp1]');
    expect(text).toContain('[sp0]atrim=start_sample=0:end_sample=1000');
    expect(text).toContain('[sp1]atrim=start_sample=5000:end_sample=6000');
    expect(text).toMatch(/\[cut2\]\[cut3\]concat=n=2:v=0:a=1\[speech4\]$/);
  });

  it('skips the split and fades for a single span', () => {
    const graph = new FilterGraphBuilder();
    buildSpeechChain(graph, { input: '0:a:0', spans: [span(100, 2000)], sampleRate: 48_000 });
    expect(graph.build()).toBe(
      '[0:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,' +
        'atrim=start_sample=100:end_sample=2100,asetpts=PTS-STARTPTS,apad=whole_len=2000[speech0]',
    );
  });

  it('shortens fades on spans shorter than two fades', () => {
    const graph = new FilterGraphBuilder();
    buildSpeechChain(graph, {
      input: '0:a:0',
      spans: [span(0, 1000), span(5000, 600), span(9000, 1000)],
      sampleRate: 48_000,
    });
    expect(graph.build()).toContain(
      'afade=t=in:start_sample=0:nb_samples=300,afade=t=out:start_sample=300:nb_samples=300',
    );
  });

  it('rejects an empty span list (callers use buildSilence)', () => {
    expect(() =>
      buildSpeechChain(new FilterGraphBuilder(), { input: '0:a:0', spans: [], sampleRate: 48_000 }),
    ).toThrow(/at least one span/);
  });
});

describe('buildSpeechChain when the source audio runs out', () => {
  // atrim alone stops at the end of the source audio, so a span past it comes out short
  // and the reel's audio ends before its video. apad fills each span to its exact length.
  it('pads every span with silence to exactly its sample count, before its fades', () => {
    const graph = new FilterGraphBuilder();
    buildSpeechChain(graph, {
      input: '0:a:0',
      spans: [span(0, 1000), span(5000, 1500)],
      sampleRate: 48_000,
    });
    const text = graph.build();
    expect(text).toContain('asetpts=PTS-STARTPTS,apad=whole_len=1000,afade=t=out');
    expect(text).toContain('asetpts=PTS-STARTPTS,apad=whole_len=1500,afade=t=in');
  });
});

describe('buildSilence', () => {
  it('makes exactly the requested number of stereo samples', () => {
    const graph = new FilterGraphBuilder();
    expect(buildSilence(graph, { sampleCount: 1234, sampleRate: 48_000 })).toBe('silence0');
    expect(graph.build()).toBe(
      'anullsrc=r=48000:cl=stereo,atrim=end_sample=1234,aformat=sample_fmts=fltp[silence0]',
    );
  });
});
