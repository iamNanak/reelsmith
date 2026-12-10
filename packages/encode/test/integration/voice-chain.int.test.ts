import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import type { FrameSpanPlan } from '../../src/domain/frame-spans.js';
import { reelAudioGraph, reelInputArgs, type VoiceSpec } from '../../src/domain/reel-audio.js';
import { levelVoice } from '../../src/application/level-voice.js';
import { measureVoice } from '../../src/application/measure-loudness.js';
import { ffmpegBytes, ffmpegPresent, ffmpegSync, makeTempDir, toolDeps } from './ffmpeg-env.js';

/*
 * A 3 s "voice": a rising tone (a chirp, so it never repeats and lag is unambiguous) at 0.3 in
 * 0.5–1.0 s and 1.5–2.5 s with sharp onsets, over a steady hiss at 0.003 (about −56 dBFS).
 * One kept span, so output time equals source time.
 */
const RATE = 48_000;
const plan: FrameSpanPlan = {
  spans: [
    {
      startFrame: 0,
      endFrame: 90,
      outputStartFrame: 0,
      sourceStartSample: 0,
      sampleCount: 144_000,
    },
  ],
  frameCount: 90,
  sampleCount: 144_000,
};
const SOURCE =
  "aevalsrc=exprs='0.3*sin(2*PI*(200*t+400*t*t))*(between(t,0.5,1)+between(t,1.5,2.5))+0.003*(random(1)*2-1)':s=48000:d=3";

function render(path: string, voice?: VoiceSpec): Float32Array {
  const graph = new FilterGraphBuilder();
  const spec = {
    sourcePath: path,
    sourceHasAudio: true,
    plan,
    ...(voice === undefined ? {} : { voice }),
  };
  const out = reelAudioGraph(graph, spec);
  const bytes = ffmpegBytes([
    ...reelInputArgs(spec),
    ...['-filter_complex', graph.build(), '-map', `[${out}]`, '-ac', '1', '-f', 'f32le', '-'],
  ]);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

function rmsDb(samples: Float32Array, fromS: number, toS: number): number {
  let sum = 0;
  const from = Math.round(fromS * RATE);
  const to = Math.round(toS * RATE);
  for (let i = from; i < to; i++) sum += (samples[i] ?? 0) ** 2;
  return 10 * Math.log10(sum / (to - from) + 1e-20);
}

/** The lag (samples) where `b` best matches `a` over a stretch of the first burst. */
function lagOf(a: Float32Array, b: Float32Array): number {
  let best = 0;
  let bestScore = -Infinity;
  for (let lag = -2400; lag <= 2400; lag += 1) {
    let score = 0;
    for (let i = 30_000; i < 40_000; i += 4) score += (a[i] ?? 0) * (b[i + lag] ?? 0);
    if (score > bestScore) [best, bestScore] = [lag, score];
  }
  return best;
}

describe.skipIf(!ffmpegPresent)('voice clean-up and censor on real ffmpeg', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip = '';

  beforeAll(async () => {
    temp = await makeTempDir();
    clip = join(temp.dir, 'voice.wav');
    ffmpegSync(['-f', 'lavfi', '-i', SOURCE, '-ac', '2', '-c:a', 'pcm_f32le', clip]);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('keeps every sample, the sync and the word onsets, and lowers the hiss', () => {
    const dry = render(clip);
    const wet = render(clip, { enhance: 'standard' });
    expect(wet.length).toBe(plan.sampleCount);
    // Within 1 ms: the EQ's phase shift moves it a sample or two, afftdn would add 1200.
    expect(Math.abs(lagOf(dry, wet))).toBeLessThanOrEqual(48);
    // A word's first 20 ms are as loud as its middle (afftdn alone leaves them ~30 dB down).
    expect(rmsDb(wet, 1.5, 1.52)).toBeGreaterThan(rmsDb(wet, 1.8, 1.82) - 3);
    expect(rmsDb(wet, 0.1, 0.4)).toBeLessThan(rmsDb(dry, 0.1, 0.4) - 6);
  });

  it('mutes a word span and fills it with a tone when bleeping', () => {
    const ranges = [{ startMs: 1_700, endMs: 1_900 }];
    const muted = render(clip, { censor: { mode: 'mute', ranges } });
    const bleeped = render(clip, { censor: { mode: 'bleep', ranges } });
    expect(rmsDb(muted, 1.68, 1.92)).toBeLessThan(-90);
    expect(rmsDb(muted, 2.0, 2.4)).toBeGreaterThan(-20);
    expect(rmsDb(bleeped, 1.68, 1.92)).toBeCloseTo(-23, 0);
  });

  it('levels the cleaned voice back to its own loudness', async () => {
    const spec = { sourcePath: clip, sourceHasAudio: true, plan };
    const leveled = await levelVoice(toolDeps(), { ...spec, voice: { enhance: 'strong' } });
    if (!leveled.ok) throw new Error(leveled.error.message);
    expect(Math.abs(leveled.value.voice?.makeupDb ?? 0)).toBeGreaterThan(0.5);
    const dry = await measureVoice(toolDeps(), spec);
    const wet = await measureVoice(toolDeps(), leveled.value);
    if (!dry.ok || !wet.ok) throw new Error('loudness not measured');
    expect(wet.value.inputI).toBeCloseTo(dry.value.inputI, 0);
  });
});
