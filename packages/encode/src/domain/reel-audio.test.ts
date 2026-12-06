import { describe, expect, it } from 'vitest';
import { FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import { reelAudioGraph, reelInputArgs } from './reel-audio.js';

const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 30, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 48_000 },
    {
      startFrame: 60,
      endFrame: 90,
      outputStartFrame: 30,
      sourceStartSample: 96_000,
      sampleCount: 48_000,
    },
  ],
  frameCount: 60,
  sampleCount: 96_000,
};

const music = { path: '/m/track.mp3', fit: 'loop' as const, gainDb: -6, fadeOutMs: 1000 };

describe('reelInputArgs', () => {
  it('opens the source, then the music (looped) as input 1', () => {
    expect(reelInputArgs({ sourcePath: '/c/clip.mov', sourceHasAudio: true, plan, music })).toEqual(
      [...['-i', '/c/clip.mov', '-stream_loop', '-1', '-i', '/m/track.mp3']],
    );
    expect(reelInputArgs({ sourcePath: '/c/clip.mov', sourceHasAudio: true, plan })).toEqual([
      '-i',
      '/c/clip.mov',
    ]);
  });
});

describe('reelAudioGraph', () => {
  it('cuts speech from the source audio when there is no music', () => {
    const graph = new FilterGraphBuilder();
    const out = reelAudioGraph(graph, { sourcePath: '/c', sourceHasAudio: true, plan });
    expect(graph.build()).toContain('[0:a:0]aresample=48000');
    expect(graph.build()).toContain(`concat=n=2:v=0:a=1[${out}]`);
  });

  it('uses exact-length silence when the source has no audio', () => {
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, { sourcePath: '/c', sourceHasAudio: false, plan });
    expect(graph.build()).toBe(
      'anullsrc=r=48000:cl=stereo,atrim=end_sample=96000,aformat=sample_fmts=fltp[silence0]',
    );
  });

  it('shifts input numbers when the clip is not input 0 (frame mode)', () => {
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, { sourcePath: '/c', sourceHasAudio: true, plan, music, sourceInput: 1 });
    expect(graph.build()).toContain('[1:a:0]aresample=48000');
    expect(graph.build()).toContain('[2:a:0]aresample=48000');
  });

  it('ducks music under speech when duckDb is set', () => {
    const graph = new FilterGraphBuilder();
    const out = reelAudioGraph(graph, {
      sourcePath: '/c',
      sourceHasAudio: true,
      plan,
      music: { ...music, duckDb: 12 },
    });
    const text = graph.build();
    expect(text).toContain('[1:a:0]aresample=48000');
    expect(text).toContain('atrim=end_sample=96000');
    expect(text).toContain('sidechaincompress=');
    expect(text.endsWith(`[${out}]`)).toBe(true);
  });

  it('mixes music without ducking when duckDb is absent (no speech)', () => {
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, { sourcePath: '/c', sourceHasAudio: false, plan, music });
    expect(graph.build()).not.toContain('sidechaincompress');
    expect(graph.build()).toContain('amix=inputs=2');
  });
});
