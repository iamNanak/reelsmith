import { join } from 'node:path';
import type { Grade, Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeSourceReel } from '../../src/application/encode-source-reel.js';
import { openSourceFrames } from '../../src/application/open-source-frames.js';
import { ffmpegPresent, ffmpegSync, lavfi, makeTempDir } from './ffmpeg-env.js';
import { analysisOf, reelDeps, videoFacts } from './reel-fixtures.js';

const rate = { num: 30, den: 1 };
const SECONDS = 2;
const shape = { width: 640, height: 360, seconds: SECONDS, hasAudio: true, rate };
const word = (i: number, startMs: number, endMs: number) => ({
  i,
  text: `w${String(i)}`,
  emphasis: false,
  source: { startMs, endMs },
  output: { startMs, endMs },
});
// One segment, no cuts: output frame n = source frame n. Word 1 sits at frames 30–42.
const timeline: Timeline = {
  durationMs: 2000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 2000, outputStartMs: 0 }],
  words: [word(0, 100, 400), word(1, 1000, 1400)],
};
const ranged: Grade = {
  lutId: 'neutral',
  strength: 0,
  ranges: [{ anchor: { startWord: 1, endWord: 1 }, lutId: 'warm', strength: 1 }],
};

async function centres(clip: string, grade?: Grade): Promise<number[][]> {
  const source = openSourceFrames(reelDeps(), {
    analysis: analysisOf(clip, shape),
    timeline,
    canvas: '1:1',
    ...(grade === undefined ? {} : { grade }),
  });
  if (!source.ok) throw new Error(source.error.code);
  const out: number[][] = [];
  for await (const frame of source.value.frames()) {
    const at = ((frame.height >> 1) * frame.width + (frame.width >> 1)) * 4;
    out.push([...frame.data.subarray(at, at + 3)]);
  }
  return out;
}

const red = (rgb: number[] | undefined): number => rgb?.[0] ?? Number.NaN;

describe.skipIf(!ffmpegPresent)('grade ranges (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let grey: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    grey = join(temp.dir, 'grey.mkv');
    const tone = '0.05*sin(2*PI*300*t)';
    ffmpegSync([
      ...['-f', 'lavfi', '-i', lavfi('color', { c: '0x808080', s: '640x360', r: 30, d: SECONDS })],
      ...[
        '-f',
        'lavfi',
        '-i',
        lavfi('aevalsrc', { exprs: `${tone}|${tone}`, s: 48000, d: SECONDS }),
      ],
      ...['-c:v', 'ffv1', '-c:a', 'pcm_s16le', '-color_primaries', 'bt709'],
      ...['-color_trc', 'bt709', '-colorspace', 'bt709', grey],
    ]);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('shows the range look on its words, fades around them, and leaves the rest alone', async () => {
    const plain = await centres(grey);
    const graded = await centres(grey, ranged);
    const warm = await centres(grey, { lutId: 'warm', strength: 1 });
    expect(graded).toHaveLength(60);
    // Untouched before the fade-in (from 500 ms = frame 15) and after the fade-out (to frame 57),
    // within the ±1 the RGB round trip of any graded chain gives on some ffmpeg builds.
    for (const n of [0, 14, 57, 59]) {
      graded[n]?.forEach((v, c) => {
        expect(Math.abs(v - (plain[n]?.[c] ?? 0))).toBeLessThanOrEqual(1);
      });
    }
    // Full look on the word (frames 30–41).
    for (const n of [30, 36, 41]) {
      graded[n]?.forEach((v, c) => {
        expect(Math.abs(v - (warm[n]?.[c] ?? 0))).toBeLessThanOrEqual(1);
      });
    }
    // Halfway through the fade-in (frame 22), red sits between plain and warm.
    const lift = red(warm[22]) - red(plain[22]);
    expect(lift).toBeGreaterThanOrEqual(4);
    const mid = red(graded[22]) - red(plain[22]);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(lift);
  });

  it('source mode encodes a reel with a range', async () => {
    const outPath = join(temp.dir, 'ranged.mp4');
    const result = await encodeSourceReel(reelDeps(), {
      sourcePath: grey,
      frameRate: rate,
      timeline,
      outPath,
      canvas: '1:1',
      grade: ranged,
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    expect(videoFacts(outPath)).toEqual({ width: 1080, height: 1080, frames: 60 });
  });
});
