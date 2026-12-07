import { join } from 'node:path';
import type { Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeSourceReel } from '../../src/application/encode-source-reel.js';
import { openReelEncoder } from '../../src/application/open-reel-encoder.js';
import { openSourceFrames } from '../../src/application/open-source-frames.js';
import { filter, FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import { frameToMs } from '../../src/domain/rational.js';
import {
  ffmpegPresent,
  ffmpegSync,
  ffprobeJson,
  lavfi,
  makeTempDir,
  measureEbur128,
} from './ffmpeg-env.js';
import { analysisOf, reelDeps } from './reel-fixtures.js';

/*
 * Clips whose audio ends BEFORE the video (a `-c copy` cut often leaves the audio a few ms
 * short). The reel's audio must still last exactly as long as its video: the source audio,
 * then silence. Each reel goes through the real encoder and verifyOutput's one-frame check.
 */

const ntsc = { num: 30000, den: 1001 };
const VIDEO_SECONDS = 3;
const tone = '0.05*sin(2*PI*300*t)*(0.6+0.4*sin(2*PI*3*t))';

function makeClip(path: string, audioSeconds: number | undefined): void {
  const video = new FilterGraphBuilder()
    .chain({
      filters: [
        filter('color', { c: 'gray', s: '320x180', r: '30000/1001', d: VIDEO_SECONDS }),
        filter('format', ['yuv420p']),
      ],
    })
    .build();
  const audio =
    audioSeconds === undefined
      ? []
      : [
          '-f',
          'lavfi',
          '-i',
          lavfi('aevalsrc', { exprs: `${tone}|${tone}`, s: 48000, d: audioSeconds }),
        ];
  ffmpegSync([
    ...['-f', 'lavfi', '-i', video, ...audio],
    ...['-c:v', 'ffv1', ...(audioSeconds === undefined ? [] : ['-c:a', 'pcm_s16le']), path],
  ]);
}

const keep = (startMs: number, endMs: number): Timeline => ({
  durationMs: endMs - startMs,
  segments: [{ sourceStartMs: startMs, sourceEndMs: endMs, outputStartMs: 0 }],
  words: [],
});

interface Lengths {
  readonly frames: number;
  readonly videoMs: number;
  readonly audioMs: number;
}

function lengths(path: string): Lengths {
  const { streams } = ffprobeJson(path) as {
    streams: { codec_type: string; nb_frames?: string; duration?: string }[];
  };
  const of = (type: string) => streams.find((s) => s.codec_type === type);
  return {
    frames: Number(of('video')?.nb_frames),
    videoMs: Number(of('video')?.duration) * 1000,
    audioMs: Number(of('audio')?.duration) * 1000,
  };
}

const ONE_FRAME_MS = frameToMs(1, ntsc);

describe.skipIf(!ffmpegPresent)('reels from clips whose audio ends before the video', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  const clip = (name: string): string => join(temp.dir, name);

  beforeAll(async () => {
    temp = await makeTempDir();
    makeClip(clip('short40ms.mkv'), VIDEO_SECONDS - 0.04);
    makeClip(clip('short1s.mkv'), VIDEO_SECONDS - 1);
    makeClip(clip('mute.mkv'), undefined);
    makeClip(clip('long1s.mkv'), VIDEO_SECONDS + 1);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  async function encode(name: string, timeline: Timeline): Promise<Lengths> {
    const outPath = join(temp.dir, `${name}.mp4`);
    const result = await encodeSourceReel(reelDeps(), {
      sourcePath: clip(name),
      frameRate: ntsc,
      timeline,
      outPath,
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    return lengths(outPath);
  }

  it.each([
    ['short40ms.mkv', 'a few ms'],
    ['short1s.mkv', '1 s'],
  ])('%s (audio %s short): audio lasts the whole reel, still −14 LUFS', async (name) => {
    const outPath = join(temp.dir, `${name}.mp4`);
    const result = await encodeSourceReel(reelDeps(), {
      sourcePath: clip(name),
      frameRate: ntsc,
      timeline: keep(0, VIDEO_SECONDS * 1000),
      outPath,
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    const out = lengths(outPath);
    expect(out.frames).toBe(90);
    expect(Math.abs(out.audioMs - out.videoMs)).toBeLessThanOrEqual(ONE_FRAME_MS);
    // EBU R128 gating ignores the padded silence, so the speech still lands on target.
    const loudness = measureEbur128(outPath);
    expect(loudness.integratedLufs).toBeGreaterThanOrEqual(-15);
    expect(loudness.integratedLufs).toBeLessThanOrEqual(-13);
    expect(loudness.truePeakDbtp).toBeLessThanOrEqual(-1);
  });

  it('a cut that keeps only the silent tail gets a silent track of the right length', async () => {
    const out = await encode('short1s.mkv', keep(2200, 3000));
    expect(out.frames).toBe(24);
    expect(Math.abs(out.audioMs - out.videoMs)).toBeLessThanOrEqual(ONE_FRAME_MS);
  });

  it('a clip with no audio stream still gets a silent track of the right length', async () => {
    const out = await encode('mute.mkv', keep(500, 2500));
    expect(out.frames).toBe(60);
    expect(Math.abs(out.audioMs - out.videoMs)).toBeLessThanOrEqual(ONE_FRAME_MS);
  });

  /** The render path: source frames piped through openReelEncoder, verified on close. */
  async function frameMode(name: string, timeline: Timeline, seconds: number): Promise<Lengths> {
    const media = { width: 320, height: 180, seconds, hasAudio: true, rate: ntsc };
    const analysis = analysisOf(clip(name), media);
    const outPath = join(temp.dir, `frames-${name}.mp4`);
    const sink = await openReelEncoder(reelDeps(), { analysis, timeline, outPath });
    if (!sink.ok) throw new Error(sink.error.message);
    const source = openSourceFrames(reelDeps(), { analysis, timeline });
    if (!source.ok) throw new Error(source.error.message);
    for await (const frame of source.value.frames()) await sink.value.write(frame.data);
    const closed = await sink.value.close();
    if (!closed.ok) throw new Error(`${closed.error.code}: ${closed.error.message}`);
    return lengths(outPath);
  }

  it('frame mode (the render path) passes verify when the audio ends 40 ms early', async () => {
    const out = await frameMode('short40ms.mkv', keep(0, VIDEO_SECONDS * 1000), VIDEO_SECONDS);
    expect(out.frames).toBe(90);
    expect(Math.abs(out.audioMs - out.videoMs)).toBeLessThanOrEqual(ONE_FRAME_MS);
  });

  it('frame mode, audio longer than video: the P1-F tail hold still passes', async () => {
    const out = await frameMode('long1s.mkv', keep(2000, 4000), VIDEO_SECONDS + 1);
    expect(out.frames).toBe(60);
    expect(Math.abs(out.audioMs - out.videoMs)).toBeLessThanOrEqual(ONE_FRAME_MS);
  });
});
