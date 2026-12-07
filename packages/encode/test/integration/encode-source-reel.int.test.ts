import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Timeline, TimelineSegment } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { createFolderAssetLibrary } from '../../src/adapters/folder-asset-library.adapter.js';
import { createNodeOutputFs } from '../../src/adapters/node-output-fs.adapter.js';
import { encodeSourceReel, type SourceReelDeps } from '../../src/application/encode-source-reel.js';
import { filter, FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import { frameSpans } from '../../src/domain/frame-spans.js';
import { frameToMs, SAMPLE_RATE } from '../../src/domain/rational.js';
import {
  encoders,
  ffmpegPresent,
  ffmpegStderr,
  ffmpegSync,
  ffprobeJson,
  lavfi,
  makeTempDir,
  measureEbur128,
  toolDeps,
} from './ffmpeg-env.js';

const ntsc = { num: 30000, den: 1001 };
const CLIP_SECONDS = 40;

/** Source frame n has luma 16 + (n mod 50) × 4, so every output frame says where it came from. */
const lumaOf = (sourceFrame: number): number => 16 + (sourceFrame % 50) * 4;

const tone = '0.05*sin(2*PI*300*t)*(0.6+0.4*sin(2*PI*3*t))';
/** Quiet (≈ −30 LUFS), smooth: a 300 Hz tone with a 3 Hz syllable rhythm. */
const SPEECH_TONE = lavfi('aevalsrc', { exprs: `${tone}|${tone}`, s: 44100, d: CLIP_SECONDS });
/**
 * Very quiet (≈ −43 LUFS) pink-noise "syllables" with a speech-like crest factor; reaching
 * −14 LUFS needs ~29 dB of gain. (A fixture whose loudness is DOMINATED by near-full-scale
 * spikes cannot reach −14 LUFS under −1 dBTP at all; loudnorm's dynamic fallback then lands
 * several LU low. Real speech does not behave like that.)
 */
const SPEECHY_NOISE = new FilterGraphBuilder()
  .chain({
    filters: [
      filter('anoisesrc', { c: 'pink', a: 0.05, d: CLIP_SECONDS, r: 48000, seed: 7 }),
      filter('volume', { volume: '0.3+0.7*abs(sin(2*PI*2.5*t))', eval: 'frame' }),
    ],
  })
  .build();

function makeClip(path: string, audio: string | undefined): void {
  const video = new FilterGraphBuilder()
    .chain({
      filters: [
        filter('color', { c: 'black', s: '320x180', r: '30000/1001', d: CLIP_SECONDS }),
        filter('format', ['yuv420p']),
        filter('geq', { lum: '16+mod(N,50)*4', cb: 128, cr: 128 }),
      ],
    })
    .build();
  ffmpegSync([
    ...['-f', 'lavfi', '-i', video],
    ...(audio === undefined ? [] : ['-f', 'lavfi', '-i', audio, '-c:a', 'pcm_s16le']),
    ...['-c:v', 'ffv1', path],
  ]);
}

/** 41 kept segments = 40 cuts, uneven and not frame-aligned. */
function fortyCuts(): Timeline {
  const segments: TimelineSegment[] = [];
  let source = 0;
  let output = 0;
  for (let i = 0; i <= 40; i += 1) {
    const length = 450 + ((i * 37) % 200) + (i % 7);
    segments.push({ sourceStartMs: source, sourceEndMs: source + length, outputStartMs: output });
    source += length + 200 + ((i * 53) % 150);
    output += length;
  }
  return { durationMs: output, segments, words: [] };
}

function deps(): SourceReelDeps {
  const tools = toolDeps();
  return {
    ...tools,
    probe: createFfprobeSourceProbe(tools),
    fs: createNodeOutputFs(),
    assets: createFolderAssetLibrary(),
    encoders,
  };
}

function frameLumas(path: string): number[] {
  const stderr = ffmpegStderr([
    ...['-nostats', '-i', path, '-map', '0:v:0'],
    ...['-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'],
  ]);
  return [...stderr.matchAll(/lavfi\.signalstats\.YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
}

interface StreamInfo {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  nb_frames?: string;
  duration?: string;
  sample_rate?: string;
}

function streams(path: string): { video: StreamInfo; audio: StreamInfo } {
  const json = ffprobeJson(path) as { streams: StreamInfo[] };
  const video = json.streams.find((s) => s.codec_type === 'video');
  const audio = json.streams.find((s) => s.codec_type === 'audio');
  if (video === undefined || audio === undefined) throw new Error('missing stream');
  return { video, audio };
}

describe.skipIf(!ffmpegPresent)('encodeSourceReel (real ffmpeg + VideoToolbox)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    clip = join(temp.dir, 'clip.mkv');
    makeClip(clip, SPEECH_TONE);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('encodes 40 cuts at 29.97: -14 LUFS, ≤ -1 dBTP, A/V within 1 frame, exact frames', async () => {
    const timeline = fortyCuts();
    const outPath = join(temp.dir, 'reel.mp4');
    const percents: number[] = [];
    const result = await encodeSourceReel(deps(), {
      sourcePath: clip,
      frameRate: ntsc,
      timeline,
      outPath,
      onProgress: (p) => percents.push(p.percent),
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    expect(existsSync(outPath)).toBe(true);
    expect(existsSync(`${outPath}.part`)).toBe(false);
    expect(percents.at(-1)).toBe(100);

    const plan = frameSpans(timeline.segments, { rate: ntsc, sampleRate: SAMPLE_RATE });
    const { video, audio } = streams(outPath);
    expect(video).toMatchObject({ codec_name: 'h264', width: 1080, height: 1920 });
    expect(Number(video.nb_frames)).toBe(plan.frameCount);
    expect(audio).toMatchObject({ codec_name: 'aac', sample_rate: '48000' });
    const videoMs = Number(video.duration) * 1000;
    const audioMs = Number(audio.duration) * 1000;
    expect(Math.abs(audioMs - videoMs)).toBeLessThanOrEqual(frameToMs(1, ntsc));

    const loudness = measureEbur128(outPath);
    expect(loudness.integratedLufs).toBeGreaterThanOrEqual(-15);
    expect(loudness.integratedLufs).toBeLessThanOrEqual(-13);
    expect(loudness.truePeakDbtp).toBeLessThanOrEqual(-1);

    const lumas = frameLumas(outPath);
    expect(lumas).toHaveLength(plan.frameCount);
    const expected = plan.spans.flatMap((span) =>
      Array.from({ length: span.endFrame - span.startFrame }, (_, k) =>
        lumaOf(span.startFrame + k),
      ),
    );
    const worst = Math.max(...lumas.map((luma, j) => Math.abs(luma - (expected[j] ?? -99))));
    expect(worst).toBeLessThan(1.5); // one frame off would be ≥ 4

    console.info(
      `[encode] 40 cuts @29.97: frames=${String(plan.frameCount)} videoMs=${videoMs.toFixed(1)} ` +
        `audioMs=${audioMs.toFixed(1)} I=${String(loudness.integratedLufs)} LUFS ` +
        `TP=${String(loudness.truePeakDbtp)} dBTP (source measured ${String(result.value.loudness.inputI)} LUFS) ` +
        `worstLumaError=${worst.toFixed(2)}`,
    );
  });

  it('reaches -14 LUFS under -1 dBTP when quiet speech-like audio is raised ~29 dB', async () => {
    const quiet = join(temp.dir, 'quiet-speech.mkv');
    makeClip(quiet, SPEECHY_NOISE);
    const timeline: Timeline = {
      durationMs: 10_000,
      segments: [{ sourceStartMs: 0, sourceEndMs: 10_000, outputStartMs: 0 }],
      words: [],
    };
    const outPath = join(temp.dir, 'quiet-speech.mp4');
    const result = await encodeSourceReel(deps(), {
      sourcePath: quiet,
      frameRate: ntsc,
      timeline,
      outPath,
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    const loudness = measureEbur128(outPath);
    console.info(
      `[encode] quiet speech-like noise: I=${String(loudness.integratedLufs)} LUFS TP=${String(loudness.truePeakDbtp)} dBTP ` +
        `(source measured I=${String(result.value.loudness.inputI)} TP=${String(result.value.loudness.inputTp)})`,
    );
    expect(loudness.integratedLufs).toBeGreaterThanOrEqual(-15);
    expect(loudness.integratedLufs).toBeLessThanOrEqual(-13);
    expect(loudness.truePeakDbtp).toBeLessThanOrEqual(-1);
  });

  it('gives a clip with no audio a silent AAC track of the same length', async () => {
    const mute = join(temp.dir, 'mute.mkv');
    makeClip(mute, undefined);
    const timeline: Timeline = {
      durationMs: 3000,
      segments: [{ sourceStartMs: 1000, sourceEndMs: 4000, outputStartMs: 0 }],
      words: [],
    };
    const outPath = join(temp.dir, 'mute reel é.mp4');
    const result = await encodeSourceReel(deps(), {
      sourcePath: mute,
      frameRate: ntsc,
      timeline,
      outPath,
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    const { video, audio } = streams(outPath);
    expect(Number(video.nb_frames)).toBe(90);
    expect(Math.abs(Number(audio.duration) - Number(video.duration)) * 1000).toBeLessThanOrEqual(
      frameToMs(1, ntsc),
    );
  });

  it('reports ABORTED and leaves no .part file when cancelled', async () => {
    const controller = new AbortController();
    const outPath = join(temp.dir, 'aborted.mp4');
    const pending = encodeSourceReel(deps(), {
      sourcePath: clip,
      frameRate: ntsc,
      timeline: fortyCuts(),
      outPath,
      signal: controller.signal,
      onProgress: (p) => {
        if (p.stage === 'encode') controller.abort();
      },
    });
    const result = await pending;
    expect(result.ok ? undefined : result.error.code).toBe('ABORTED');
    expect(existsSync(`${outPath}.part`)).toBe(false);
    expect(existsSync(outPath)).toBe(false);
  });
});
