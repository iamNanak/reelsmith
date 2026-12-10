import type { Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { FilterGraphBuilder } from './filter-graph.js';
import { frameSpans } from './frame-spans.js';
import { buildSoundChain, mixSounds, placeSounds } from './sfx-chain.js';

const rate = { num: 30, den: 1 };
const grid = { rate, sampleRate: 48_000 };

// Keep 0–1000 ms and 2000–3000 ms: source 2500 ms plays at output 1500 ms.
const timeline: Timeline = {
  durationMs: 2000,
  segments: [
    { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
    { sourceStartMs: 2000, sourceEndMs: 3000, outputStartMs: 1000 },
  ],
  words: [],
};
const plan = frameSpans(timeline.segments, grid);

const sound = (id: string, atMs: number) => ({ id, path: `/s/${id}.wav`, atMs, gainDb: -6 });

describe('placeSounds', () => {
  it('maps source time to the output sample through the cuts', () => {
    const { placed, cut } = placeSounds({
      sounds: [sound('a', 0), sound('b', 500), sound('c', 2500)],
      timeline,
      plan,
      grid,
    });
    expect(cut).toEqual([]);
    expect(placed.map((p) => p.startSample)).toEqual([0, 24_000, 72_000]);
    expect(placed[2]).toEqual({
      id: 'c',
      path: '/s/c.wav',
      startSample: 72_000,
      gainDb: -6,
      sourceMs: 2500,
    });
  });

  it('drops a sound inside a cut or past the end, keeping plan order for the rest', () => {
    const { placed, cut } = placeSounds({
      sounds: [sound('in-cut', 1500), sound('kept', 2100), sound('after', 3500)],
      timeline,
      plan,
      grid,
    });
    expect(placed.map((p) => p.id)).toEqual(['kept']);
    expect(cut).toEqual(['in-cut', 'after']);
  });

  it('places a sound at an inclusive segment end via toOutputMs, or drops it at the very end', () => {
    const { placed, cut } = placeSounds({
      sounds: [sound('edge', 1000), sound('end', 3000)],
      timeline,
      plan,
      grid,
    });
    expect(placed.map((p) => [p.id, p.startSample])).toEqual([['edge', 48_000]]);
    expect(cut).toEqual(['end']);
  });
});

describe('buildSoundChain', () => {
  it('normalises, sets gain, delays by samples and pads/trims to the reel', () => {
    const graph = new FilterGraphBuilder();
    const out = buildSoundChain(graph, {
      input: '2:a:0',
      sound: { id: 'a', path: '/s/a.wav', startSample: 72_000, gainDb: -9 },
      sampleCount: 96_000,
      sampleRate: 48_000,
    });
    expect(graph.build()).toBe(
      '[2:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,' +
        'asetpts=PTS-STARTPTS,volume=volume=-9dB,adelay=delays=72000S:all=1,apad,' +
        `atrim=end_sample=96000[${out}]`,
    );
  });
});

describe('mixSounds', () => {
  it('returns the bed unchanged when there are no sounds', () => {
    const graph = new FilterGraphBuilder();
    expect(mixSounds(graph, 'bed', [])).toBe('bed');
    expect(graph.build()).toBe('');
  });

  it('sums the bed and every sound, bed first so its length wins', () => {
    const graph = new FilterGraphBuilder();
    const out = mixSounds(graph, 'bed', ['sfx1', 'sfx2']);
    expect(graph.build()).toBe(`[bed][sfx1][sfx2]amix=inputs=3:duration=first:normalize=0[${out}]`);
  });
});
