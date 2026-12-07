import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeSourceReel } from '../../src/application/encode-source-reel.js';
import { openReelEncoder } from '../../src/application/open-reel-encoder.js';
import { openSourceFrames } from '../../src/application/open-source-frames.js';
import { frameSpans } from '../../src/domain/frame-spans.js';
import { frameToMs, SAMPLE_RATE } from '../../src/domain/rational.js';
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
 * Phone clips and stream-copy trims (`ffmpeg -i clip.webm -t 30 -c copy`) end their audio tens
 * of ms before or after their video: 20 ms Opus packets stop at the cut while the last video
 * frame runs past it. Encode pads (or trims) the speech to the video's output length, so the
 * reel passes the strict one-frame A/V check in verifyOutput.
 */

const ntsc = { num: 30000, den: 1001 };
const ONE_FRAME_MS = frameToMs(1, ntsc);
/** The golden clip from the failing real-footage run (`pnpm golden:fetch`); skipped when absent. */
const TALKING_HEAD = fileURLToPath(
  new URL('../../../../tests/golden/clips/talking-head-01/clip.webm', import.meta.url),
);
const VP9 = ['-c:v', 'libvpx-vp9', '-b:v', '200k', '-deadline', 'realtime', '-cpu-used', '8'];

interface Stream {
  codec_type: string;
  duration?: string;
}

function streamMs(path: string, type: 'audio' | 'video'): number {
  const { streams } = ffprobeJson(path) as { streams: Stream[] };
  return Number(streams.find((s) => s.codec_type === type)?.duration ?? Number.NaN) * 1000;
}

/** What analyze reports as durationMs: the container's duration (30019 ms for th01-30s). */
function containerMs(path: string): number {
  const { format } = ffprobeJson(path) as { format: { duration: string } };
  return Math.round(Number(format.duration) * 1000);
}

function wholeClip(path: string): Timeline {
  const ms = containerMs(path);
  return {
    durationMs: ms,
    segments: [{ sourceStartMs: 0, sourceEndMs: ms, outputStartMs: 0 }],
    words: [],
  };
}

async function sourceMode(clip: string, outPath: string): Promise<void> {
  const timeline = wholeClip(clip);
  const result = await encodeSourceReel(reelDeps(), {
    sourcePath: clip,
    frameRate: ntsc,
    timeline,
    outPath,
  });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
}

/** The render path: encode's source frames piped straight into its reel encoder. */
async function frameMode(clip: string, outPath: string): Promise<void> {
  const timeline = wholeClip(clip);
  const shape = {
    width: 480,
    height: 640,
    seconds: timeline.durationMs / 1000,
    hasAudio: true,
    rate: ntsc,
  };
  const analysis = analysisOf(clip, shape);
  const sink = await openReelEncoder(reelDeps(), { analysis, timeline, outPath });
  if (!sink.ok) throw new Error(sink.error.message);
  const source = openSourceFrames(reelDeps(), { analysis, timeline });
  if (!source.ok) throw new Error(source.error.message);
  for await (const frame of source.value.frames()) await sink.value.write(frame.data);
  const closed = await sink.value.close();
  if (!closed.ok) throw new Error(`${closed.error.code}: ${closed.error.message}`);
}

function expectInSync(clip: string, outPath: string): { videoMs: number; audioMs: number } {
  const plan = frameSpans(wholeClip(clip).segments, { rate: ntsc, sampleRate: SAMPLE_RATE });
  const videoMs = streamMs(outPath, 'video');
  const audioMs = streamMs(outPath, 'audio');
  expect(Math.abs(videoMs - frameToMs(plan.frameCount, ntsc))).toBeLessThanOrEqual(ONE_FRAME_MS);
  expect(Math.abs(audioMs - videoMs)).toBeLessThanOrEqual(ONE_FRAME_MS);
  return { videoMs, audioMs };
}

describe.skipIf(!ffmpegPresent)('A/V length mismatch in the source', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  const clips: Record<string, string> = {};

  beforeAll(async () => {
    temp = await makeTempDir();
    const full = join(temp.dir, 'full.webm');
    const video = lavfi('testsrc2', { s: '320x180', r: '30000/1001', d: 4 });
    const tone = lavfi('sine', { f: 300, d: 4, r: 48000 });
    ffmpegSync([
      '-f',
      'lavfi',
      '-i',
      video,
      '-f',
      'lavfi',
      '-i',
      tone,
      ...VP9,
      '-c:a',
      'libopus',
      full,
    ]);
    // A stream-copy trim: Opus stops at 3.000 s, the last video frame runs past it.
    clips.trimmed = join(temp.dir, 'trimmed.webm');
    ffmpegSync(['-i', full, '-t', '3', '-c', 'copy', clips.trimmed]);
    // The other way round: 3 s of video, 3.04 s of audio.
    clips.longAudio = join(temp.dir, 'long-audio.mkv');
    const tail = lavfi('sine', { f: 300, d: 3.04, r: 48000 });
    const shortVideo = lavfi('testsrc2', { s: '320x180', r: '30000/1001', d: 3 });
    ffmpegSync(
      ['-f', 'lavfi', '-i', shortVideo, '-f', 'lavfi', '-i', tail].concat([
        '-c:v',
        'ffv1',
        '-c:a',
        'pcm_s16le',
        clips.longAudio,
      ]),
    );
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it.each([
    ['source mode', 'trimmed'],
    ['source mode', 'longAudio'],
    ['frame mode', 'trimmed'],
    ['frame mode', 'longAudio'],
  ])('%s, %s clip: renders with audio within one frame of video', async (mode, name) => {
    const clip = clips[name] as string;
    const outPath = join(temp.dir, `${name}-${mode.replace(' ', '-')}.mp4`);
    await (mode === 'source mode' ? sourceMode(clip, outPath) : frameMode(clip, outPath));
    expectInSync(clip, outPath);
  });

  it.skipIf(!existsSync(TALKING_HEAD))(
    'talking-head-01 cut with -t 30 -c copy (Opus 30.000 s, video 30.019 s) renders in frame mode',
    async () => {
      const clip = join(temp.dir, 'th01-30s.webm');
      ffmpegSync(['-i', TALKING_HEAD, '-t', '30', '-c', 'copy', clip]);
      const outPath = join(temp.dir, 'th01-30s.mp4');
      const started = Date.now();
      await frameMode(clip, outPath);
      const { videoMs, audioMs } = expectInSync(clip, outPath);
      const loudness = measureEbur128(outPath);
      expect(loudness.integratedLufs).toBeGreaterThanOrEqual(-15);
      expect(loudness.integratedLufs).toBeLessThanOrEqual(-13);
      // True peak is logged, not asserted: this clip (−22 LUFS, −1.7 dBTP source) needs +8 dB,
      // so loudnorm leaves linear mode and its dynamic limiter lands near −1 dBTP either way.
      console.info(
        `[encode] th01-30s frame mode: videoMs=${String(videoMs)} audioMs=${String(audioMs)} ` +
          `I=${String(loudness.integratedLufs)} LUFS TP=${String(loudness.truePeakDbtp)} dBTP ` +
          `in ${String(Date.now() - started)} ms`,
      );
    },
    180_000,
  );
});
