import { join } from 'node:path';
import type { Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeSourceReel } from '../../src/application/encode-source-reel.js';
import { voicePeakDb } from '../../src/domain/sfx-levels.js';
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

function peakDb(samples: Float32Array, fromMs: number, toMs: number): number {
  let peak = 0;
  for (let i = (fromMs * RATE) / 1000; i < (toMs * RATE) / 1000; i += 1) {
    peak = Math.max(peak, Math.abs(samples[i] ?? 0));
  }
  return 20 * Math.log10(peak);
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

  it('lands an impact 8 dB and a click 14 dB under the voice peak in the finished reel', async () => {
    const outPath = join(temp.dir, 'levelled.mp4');
    const result = await encodeSourceReel(reelDeps(), {
      sourcePath: clip,
      frameRate: rate,
      timeline,
      outPath,
      sfx: [
        { id: 'hit', trackId: 'impact-1', atMs: 5000, gainDb: -6 },
        { id: 'tap', trackId: 'click-1', atMs: 6500, gainDb: -6 },
      ],
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    const left = leftChannel(outPath);
    const voiceDb = voicePeakDb({ samples: left, sampleRate: RATE, ranges: words }) ?? 0;
    const hit = peakDb(left, 5000, 5900) - voiceDb;
    const tap = peakDb(left, 6500, 6800) - voiceDb;
    console.info(
      `[encode] voice p95 ${voiceDb.toFixed(1)} dBFS; impact ${hit.toFixed(1)} dB, click ${tap.toFixed(1)} dB vs voice`,
    );
    expect(Math.abs(hit + 8)).toBeLessThan(1.5);
    expect(Math.abs(tap + 14)).toBeLessThan(1.5);
  });
});
