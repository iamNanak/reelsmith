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

  it('opens each sound after the music and gives it its own chain', () => {
    const sounds = [
      { id: 'a', path: '/s/whoosh.wav', startSample: 1000, gainDb: -6 },
      { id: 'b', path: '/s/click.wav', startSample: 50_000, gainDb: -3 },
    ];
    const spec = { sourcePath: '/c', sourceHasAudio: true, plan, music, sounds };
    expect(reelInputArgs(spec)).toEqual([
      ...['-i', '/c', '-stream_loop', '-1', '-i', '/m/track.mp3'],
      ...['-i', '/s/whoosh.wav', '-i', '/s/click.wav'],
    ]);
    const graph = new FilterGraphBuilder();
    const out = reelAudioGraph(graph, { ...spec, music: { ...music, duckDb: 12 }, sourceInput: 1 });
    const text = graph.build();
    expect(text).toContain('[3:a:0]aresample=48000');
    expect(text).toContain('adelay=delays=1000S:all=1');
    expect(text).toContain('[4:a:0]aresample=48000');
    expect(text).toContain('adelay=delays=50000S:all=1');
    expect(text).toMatch(new RegExp(`amix=inputs=3:duration=first:normalize=0\\[${out}\\]$`));
  });

  it('numbers sounds right after the clip when there is no music', () => {
    const sounds = [{ id: 'a', path: '/s/pop.wav', startSample: 0, gainDb: -6 }];
    const spec = { sourcePath: '/c', sourceHasAudio: false, plan, sounds };
    expect(reelInputArgs(spec)).toEqual(['-i', '/c', '-i', '/s/pop.wav']);
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, spec);
    expect(graph.build()).toContain('[1:a:0]aresample=48000');
    expect(graph.build()).toContain('[silence0][sfx1]amix=inputs=2');
  });

  it('cleans the cut speech before the mix, so music ducks under the clean voice', () => {
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, {
      sourcePath: '/c',
      sourceHasAudio: true,
      plan,
      music: { ...music, duckDb: 12 },
      voice: { enhance: 'standard' },
    });
    const text = graph.build();
    expect(text).toMatch(/concat=n=2:v=0:a=1\[speech\d+\];\[speech\d+\]highpass=f=80,apad/);
    expect(text.indexOf('afftdn')).toBeLessThan(text.indexOf('sidechaincompress'));
  });

  it('hides censored words after the clean-up and before the music joins', () => {
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, {
      sourcePath: '/c',
      sourceHasAudio: true,
      plan,
      music: { ...music, duckDb: 12 },
      voice: {
        enhance: 'light',
        censor: { mode: 'bleep', ranges: [{ startMs: 2_400, endMs: 2_600 }] },
      },
    });
    const text = graph.build();
    expect(text.indexOf('acompressor')).toBeLessThan(text.indexOf('aeval'));
    expect(text).toContain('aeval=exprs=val(ch)*clip((abs(t-1.5)-0.13)/0.005\\,0\\,1)');
  });

  it('leaves speech untouched when there is nothing to hide', () => {
    const plain = new FilterGraphBuilder();
    reelAudioGraph(plain, { sourcePath: '/c', sourceHasAudio: true, plan });
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, {
      sourcePath: '/c',
      sourceHasAudio: true,
      plan,
      voice: { censor: { mode: 'mute', ranges: [{ startMs: 1_200, endMs: 1_400 }] } },
    });
    expect(graph.build()).toBe(plain.build());
  });

  it('never cleans or censors silence', () => {
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, {
      sourcePath: '/c',
      sourceHasAudio: false,
      plan,
      voice: { enhance: 'strong', censor: { mode: 'mute', ranges: [{ startMs: 0, endMs: 100 }] } },
    });
    expect(graph.build()).not.toMatch(/afftdn|aeval/);
  });

  it('gives the cleaned voice its makeup gain before any censor gate', () => {
    const graph = new FilterGraphBuilder();
    reelAudioGraph(graph, {
      sourcePath: '/c',
      sourceHasAudio: true,
      plan,
      voice: {
        enhance: 'standard',
        makeupDb: 3.4,
        censor: { mode: 'mute', ranges: [{ startMs: 100, endMs: 200 }] },
      },
    });
    expect(graph.build()).toMatch(/acompressor=[^,]+,volume=volume=3\.4dB,aeval=/);
  });
});
