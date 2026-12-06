import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measureLoudness } from '../../src/application/measure-loudness.js';
import { frameSpans } from '../../src/domain/frame-spans.js';
import { SAMPLE_RATE } from '../../src/domain/rational.js';
import {
  ffmpegPresent,
  ffmpegSync,
  lavfi,
  makeTempDir,
  measureEbur128,
  toolDeps,
} from './ffmpeg-env.js';

const rate = { num: 30, den: 1 };
const grid = { rate, sampleRate: SAMPLE_RATE };

/** 6 s clip: loud 440 Hz tone for 3 s, then 6 dB quieter for 3 s (above the
 * R128 relative gate of -10 LU, so it still counts toward integrated loudness). */
function makeClip(path: string, audio: 'tone' | 'silence' | 'none'): void {
  const tone = audio === 'tone' ? 'if(lt(t,3),0.3,0.15)*sin(2*PI*440*t)' : '0';
  const source = lavfi('aevalsrc', { exprs: `${tone}|${tone}`, s: 44100, d: 6 });
  const audioInput = audio === 'none' ? [] : ['-f', 'lavfi', '-i', source];
  ffmpegSync([
    ...['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=6'],
    ...audioInput,
    ...['-c:v', 'ffv1', ...(audio === 'none' ? [] : ['-c:a', 'pcm_s16le']), path],
  ]);
}

describe.skipIf(!ffmpegPresent)('measureLoudness (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let toneClip: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    toneClip = join(temp.dir, 'tone.mkv');
    makeClip(toneClip, 'tone');
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  // loudnorm's meter drifts up to ~1 LU from ebur128 on SHORT clips whose level changes
  // (measured: 0.97 LU at 6 s, 0.19 LU at 40 s), so agreement is checked on steady sections.
  it('agrees with ebur128 on a steady section within 0.5 LU', async () => {
    const plan = frameSpans([{ sourceStartMs: 3000, sourceEndMs: 6000, outputStartMs: 0 }], grid);
    const result = await measureLoudness(toolDeps(), {
      sourcePath: toneClip,
      sourceHasAudio: true,
      plan,
    });
    if (!result.ok) throw new Error(result.error.message);
    const reference = measureEbur128(toneClip, 'atrim=3:6,aresample=48000');
    expect(Math.abs(result.value.inputI - reference.integratedLufs)).toBeLessThan(0.5);
  });

  it('measures only the kept spans, joined across a cut', async () => {
    const quietOnly = frameSpans(
      [{ sourceStartMs: 3000, sourceEndMs: 6000, outputStartMs: 0 }],
      grid,
    );
    const loudOnly = frameSpans(
      [
        { sourceStartMs: 0, sourceEndMs: 1400, outputStartMs: 0 },
        { sourceStartMs: 1600, sourceEndMs: 2900, outputStartMs: 1400 },
      ],
      grid,
    );
    const deps = toolDeps();
    const spec = { sourcePath: toneClip, sourceHasAudio: true };
    const quiet = await measureLoudness(deps, { ...spec, plan: quietOnly });
    const loud = await measureLoudness(deps, { ...spec, plan: loudOnly });
    if (!quiet.ok || !loud.ok) throw new Error('measurement failed');
    const reference = measureEbur128(toneClip, 'atrim=0:2.9,aresample=48000');
    expect(Math.abs(loud.value.inputI - reference.integratedLufs)).toBeLessThan(0.5);
    expect(loud.value.inputI - quiet.value.inputI).toBeCloseTo(6, 0);
  });

  it('reports silence as -inf (pass 2 then leaves it alone)', async () => {
    const silent = join(temp.dir, 'silent.mkv');
    makeClip(silent, 'silence');
    const plan = frameSpans([{ sourceStartMs: 0, sourceEndMs: 6000, outputStartMs: 0 }], grid);
    const result = await measureLoudness(toolDeps(), {
      sourcePath: silent,
      sourceHasAudio: true,
      plan,
    });
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.inputI).toBeLessThan(-70);
  });

  it('measures generated silence for a clip with no audio stream', async () => {
    const mute = join(temp.dir, 'mute.mkv');
    makeClip(mute, 'none');
    const plan = frameSpans([{ sourceStartMs: 0, sourceEndMs: 6000, outputStartMs: 0 }], grid);
    const result = await measureLoudness(toolDeps(), {
      sourcePath: mute,
      sourceHasAudio: false,
      plan,
    });
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.inputI).toBeLessThan(-70);
  });

  it('includes music, and ducking keeps it well under speech', async () => {
    const track = join(temp.dir, 'music.wav');
    ffmpegSync(['-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=2', '-ac', '2', track]);
    const plan = frameSpans([{ sourceStartMs: 3000, sourceEndMs: 6000, outputStartMs: 0 }], grid);
    const spec = { sourcePath: toneClip, sourceHasAudio: true, plan };
    const music = { path: track, fit: 'loop' as const, gainDb: 0, fadeOutMs: 0 };
    const deps = toolDeps();
    const speech = await measureLoudness(deps, spec);
    const open = await measureLoudness(deps, { ...spec, music });
    const ducked = await measureLoudness(deps, { ...spec, music: { ...music, duckDb: 12 } });
    if (!speech.ok || !open.ok || !ducked.ok) throw new Error('measurement failed');
    expect(open.value.inputI).toBeGreaterThan(speech.value.inputI + 1);
    expect(ducked.value.inputI).toBeLessThan(open.value.inputI - 1);
  });
});
