import { join } from 'node:path';
import type { Sfx, Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeSourceReel } from '../../src/application/encode-source-reel.js';
import { activeLoudness, kWeight, lufs, meanSquare } from '../../src/domain/k-loudness.js';
import { LOUDNESS_CALIBRATION_DB } from '../../src/domain/sfx-levels.js';
import { ffmpegBytes, ffmpegPresent, ffmpegSync, lavfi, makeTempDir } from './ffmpeg-env.js';
import { reelDeps } from './reel-fixtures.js';

const SECONDS = 8;
const RATE = 48_000;
const rate = { num: 30, den: 1 };

// "Words": 300 Hz bursts, 500 ms on / 250 ms off for 4 s, then silence for the sound effects.
const words = Array.from({ length: 5 }, (_, i) => ({ startMs: i * 750, endMs: i * 750 + 500 }));
const gate = words.map((w) => `between(t,${String(w.startMs / 1000)},${String(w.endMs / 1000)})`);
const voice = lavfi('aevalsrc', {
  exprs: `0.3*sin(2*PI*300*t)*(${gate.join('+')})`,
  s: RATE,
  d: SECONDS,
});
const picture = lavfi('color', { c: '0x406080', s: '640x360', r: 30, d: SECONDS });

const timeline: Timeline = {
  durationMs: SECONDS * 1000,
  segments: [{ sourceStartMs: 0, sourceEndMs: SECONDS * 1000, outputStartMs: 0 }],
  words: words.map((range, i) => ({
    i,
    text: `w${String(i)}`,
    emphasis: false,
    source: range,
    output: range,
  })),
};

/** The left channel of the finished reel, 48 kHz floats. */
function leftChannel(path: string): Float32Array {
  const args = ['-i', path, '-map', '0:a:0', '-af', 'pan=mono|c0=c0', '-f', 'f32le', '-'];
  const bytes = ffmpegBytes(args);
  return new Float32Array(new Uint8Array(bytes).buffer, 0, Math.floor(bytes.length / 4));
}

const slice = (samples: Float32Array, fromMs: number, toMs: number) =>
  samples.subarray((fromMs * RATE) / 1000, (toMs * RATE) / 1000);

/** Least-squares gain from `b` to `a`. */
function fit(a: Float32Array, b: Float32Array): number {
  let ab = 0;
  let bb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    ab += (a[i] ?? 0) * (b[i] ?? 0);
    bb += (b[i] ?? 0) ** 2;
  }
  return ab / bb;
}

/** Short-term loudness of the 3 s around a moment, as encode measures the voice. */
function shortTerm(samples: Float32Array, ms: number): number {
  const k = kWeight(samples);
  return lufs(meanSquare(k, ((ms - 1500) * RATE) / 1000, ((ms + 1500) * RATE) / 1000));
}

describe.skipIf(!ffmpegPresent)('sound effects levelled against the voice (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    clip = join(temp.dir, 'voice.mkv');
    ffmpegSync([
      '-f',
      'lavfi',
      '-i',
      picture,
      '-f',
      'lavfi',
      '-i',
      voice,
      '-c:v',
      'ffv1',
      '-c:a',
      'pcm_s16le',
      clip,
    ]);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  async function render(name: string, sfx: readonly Sfx[]): Promise<Float32Array> {
    const outPath = join(temp.dir, name);
    const request = { sourcePath: clip, frameRate: rate, timeline, outPath, sfx: [...sfx] };
    const result = await encodeSourceReel(reelDeps(), request);
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    return leftChannel(outPath);
  }

  it("lands an impact 8 LU and a click 14 LU under the voice's loudness in the reel", async () => {
    const left = await render('levelled.mp4', [
      { id: 'hit', trackId: 'impact-1', atMs: 3000, gainDb: -6 },
      { id: 'tap', trackId: 'click-1', atMs: 2250, gainDb: -6 },
    ]);
    const plain = await render('plain.mp4', []);
    // The final loudness pass gives the two renders slightly different gains: match them.
    const k = fit(left, plain);
    const voice = plain.map((x) => x * k);
    // The sound alone is the reel minus the reel without it, measured on its active part.
    const level = (from: number, to: number) => {
      const stem = slice(left, from, to).map((x, i) => x - (slice(voice, from, to)[i] ?? 0));
      return activeLoudness(stem) - shortTerm(voice, from) - LOUDNESS_CALIBRATION_DB;
    };
    const hit = level(3000, 3400);
    const tap = level(2250, 2400);
    console.info(`[encode] impact ${hit.toFixed(1)} LU, click ${tap.toFixed(1)} LU vs the voice`);
    expect(Math.abs(hit + 8)).toBeLessThan(1);
    expect(Math.abs(tap + 14)).toBeLessThan(1);
  }, 30_000);
});
