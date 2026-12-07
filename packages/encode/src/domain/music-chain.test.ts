import { describe, expect, it } from 'vitest';
import { FilterGraphBuilder } from './filter-graph.js';
import { buildMix, buildMusicChain, duckParams, musicInputArgs } from './music-chain.js';

describe('musicInputArgs', () => {
  it('loops the track forever only when fit is loop', () => {
    expect(musicInputArgs('loop')).toEqual(['-stream_loop', '-1']);
    expect(musicInputArgs('trim')).toEqual([]);
  });
});

describe('buildMusicChain', () => {
  it('pads or trims to the reel length, sets gain and fades out', () => {
    const graph = new FilterGraphBuilder();
    const out = buildMusicChain(graph, {
      input: '1:a:0',
      sampleCount: 480_000,
      sampleRate: 48_000,
      gainDb: -6,
      fadeOutMs: 1500,
    });
    expect(out).toBe('music0');
    expect(graph.build()).toBe(
      '[1:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,' +
        'atrim=end_sample=480000,asetpts=PTS-STARTPTS,volume=volume=-6dB,' +
        'afade=t=out:start_sample=408000:nb_samples=72000[music0]',
    );
  });

  it('clamps the fade to the reel length and skips a zero fade', () => {
    const graph = new FilterGraphBuilder();
    buildMusicChain(graph, {
      input: '1:a:0',
      sampleCount: 24_000,
      sampleRate: 48_000,
      gainDb: 0,
      fadeOutMs: 5000,
    });
    expect(graph.build()).toContain('afade=t=out:start_sample=0:nb_samples=24000');
    const noFade = new FilterGraphBuilder();
    buildMusicChain(noFade, {
      input: '1:a:0',
      sampleCount: 24_000,
      sampleRate: 48_000,
      gainDb: 0,
      fadeOutMs: 0,
    });
    expect(noFade.build()).not.toContain('afade');
  });
});

describe('duckParams', () => {
  it('reduces typical speech-level sidechain by exactly duckDb', () => {
    for (const duckDb of [10, 12, 14]) {
      const p = duckParams({ duckDb });
      const thresholdDb = 20 * Math.log10(p.threshold);
      const overDb = -20 - thresholdDb;
      expect(overDb * (1 - 1 / p.ratio)).toBeCloseTo(duckDb, 6);
      expect(p.ratio).toBeGreaterThan(1);
      expect(p.ratio).toBeLessThanOrEqual(20);
    }
  });

  it('follows the measured speech level', () => {
    const quiet = duckParams({ duckDb: 12, speechLevelDb: -30 });
    expect(20 * Math.log10(quiet.threshold)).toBeCloseTo(-50, 6);
  });

  it('uses a fast attack and a slower release so music does not pump', () => {
    const p = duckParams({ duckDb: 12 });
    expect(p.attack).toBeLessThan(p.release);
  });
});

describe('buildMix', () => {
  it('ducks music under speech with sidechaincompress', () => {
    const graph = new FilterGraphBuilder();
    const out = buildMix(graph, { speech: 's', music: 'm', duck: duckParams({ duckDb: 12 }) });
    expect(out).toBe('mix3');
    expect(graph.build()).toBe(
      '[s]asplit=2[sp0][sc1];' +
        '[m][sc1]sidechaincompress=threshold=0.01:ratio=2.5:attack=20:release=400:makeup=1[duck2];' +
        '[sp0][duck2]amix=inputs=2:duration=first:normalize=0[mix3]',
    );
  });

  it('mixes without ducking when there is no speech to duck under', () => {
    const graph = new FilterGraphBuilder();
    buildMix(graph, { speech: 's', music: 'm' });
    expect(graph.build()).toBe('[s][m]amix=inputs=2:duration=first:normalize=0[mix0]');
  });

  it('passes speech through when there is no music', () => {
    const graph = new FilterGraphBuilder();
    expect(buildMix(graph, { speech: 's' })).toBe('s');
    expect(graph.build()).toBe('');
  });

  it('adds sound effects after ducking, so effects never duck the music', () => {
    const graph = new FilterGraphBuilder();
    const out = buildMix(graph, {
      speech: 's',
      music: 'm',
      duck: duckParams({ duckDb: 12 }),
      sounds: ['fx1', 'fx2'],
    });
    const text = graph.build();
    expect(text).toContain('[m][sc1]sidechaincompress=');
    expect(text.endsWith(`[mix3][fx1][fx2]amix=inputs=3:duration=first:normalize=0[${out}]`)).toBe(
      true,
    );
  });

  it('mixes sound effects over speech alone', () => {
    const graph = new FilterGraphBuilder();
    buildMix(graph, { speech: 's', sounds: ['fx'] });
    expect(graph.build()).toBe('[s][fx]amix=inputs=2:duration=first:normalize=0[mixfx0]');
  });
});
