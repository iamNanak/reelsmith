import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Analysis, Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { createFolderAssetLibrary } from '../../src/adapters/folder-asset-library.adapter.js';
import { createNodeOutputFs } from '../../src/adapters/node-output-fs.adapter.js';
import { openReelEncoder } from '../../src/application/open-reel-encoder.js';
import { openSourceFrames, type RgbaFrame } from '../../src/application/open-source-frames.js';
import type { EncoderDeps } from '../../src/application/output-checks.js';
import { filter, FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import { frameToMs } from '../../src/domain/rational.js';
import {
  encoders,
  ffmpegPresent,
  ffmpegSync,
  ffprobeJson,
  lavfi,
  makeTempDir,
  measureEbur128,
  toolDeps,
} from './ffmpeg-env.js';

const ntsc = { num: 30000, den: 1001 };
const SECONDS = 8;

function video(lum: string, format: string): string {
  return new FilterGraphBuilder()
    .chain({
      filters: [
        filter('color', { c: 'black', s: '320x180', r: '30000/1001', d: SECONDS }),
        filter('format', [format]),
        filter('geq', format === 'gray' ? { lum } : { lum, cb: 128, cr: 128 }),
      ],
    })
    .build();
}

function analysisFor(path: string): Analysis {
  return {
    version: 1,
    id: 'synthetic',
    createdAt: '2026-12-07T00:00:00.000Z',
    media: {
      path,
      sha256: 'a'.repeat(64),
      sizeBytes: 1,
      durationMs: SECONDS * 1000,
      width: 320,
      height: 180,
      rotation: 0,
      fps: 29.97,
      frameRate: ntsc,
      isVfr: false,
      hasAudio: true,
      colour: { transfer: 'sdr' },
    },
    transcript: { language: 'en', model: 'none', words: [] },
    speech: [{ startMs: 0, endMs: SECONDS * 1000 }],
    suggestedCuts: [],
    stills: [],
    masks: { person: 'ready' },
  };
}

const timeline: Timeline = {
  durationMs: 4000,
  segments: [
    { sourceStartMs: 0, sourceEndMs: 2000, outputStartMs: 0 },
    { sourceStartMs: 3000, sourceEndMs: 5000, outputStartMs: 2000 },
  ],
  words: [],
};

function deps(): EncoderDeps {
  const tools = toolDeps();
  return {
    ...tools,
    probe: createFfprobeSourceProbe(tools),
    fs: createNodeOutputFs(),
    assets: createFolderAssetLibrary(),
    encoders,
  };
}

interface Stream {
  codec_type: string;
  nb_frames?: string;
  duration?: string;
}

function outputFacts(path: string): { frames: number; videoMs: number; audioMs: number } {
  const { streams } = ffprobeJson(path) as { streams: Stream[] };
  const pick = (type: string): Stream => {
    const stream = streams.find((s) => s.codec_type === type);
    if (stream === undefined) throw new Error(`no ${type} stream`);
    return stream;
  };
  const [video, audio] = [pick('video'), pick('audio')];
  return {
    frames: Number(video.nb_frames),
    videoMs: Number(video.duration) * 1000,
    audioMs: Number(audio.duration) * 1000,
  };
}

const pixel = (frame: RgbaFrame, x: number, y: number): number[] => {
  const at = (y * frame.width + x) * 4;
  return [...frame.data.subarray(at, at + 4)];
};

describe.skipIf(!ffmpegPresent)('frame mode (real ffmpeg + VideoToolbox)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip: string;
  let mask: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    clip = join(temp.dir, 'clip.mkv');
    mask = join(temp.dir, 'person-mask.mkv');
    const tone = '0.05*sin(2*PI*300*t)*(0.6+0.4*sin(2*PI*3*t))';
    ffmpegSync([
      ...['-f', 'lavfi', '-i', video('16+mod(N,50)*4', 'yuv420p')],
      ...[
        '-f',
        'lavfi',
        '-i',
        lavfi('aevalsrc', { exprs: `${tone}|${tone}`, s: 48000, d: SECONDS }),
      ],
      ...['-c:v', 'ffv1', '-c:a', 'pcm_s16le', clip],
    ]);
    // Person mask: left half of the frame is "person".
    ffmpegSync(['-f', 'lavfi', '-i', video('if(lt(X,W/2),255,0)', 'gray'), '-c:v', 'ffv1', mask]);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('streams exactly the kept frames as 1080×1920 RGBA with alpha 255', async () => {
    const source = openSourceFrames(deps(), { analysis: analysisFor(clip), timeline });
    if (!source.ok) throw new Error(source.error.message);
    expect(source.value.frameCount).toBe(120);
    const reds: number[] = [];
    const sizes = new Set<number>();
    const alphas = new Set<number>();
    for await (const frame of source.value.frames()) {
      sizes.add(frame.data.length);
      reds.push(pixel(frame, 540, 960)[0] ?? -1);
      alphas.add(pixel(frame, 10, 10)[3] ?? -1);
    }
    expect([...sizes]).toEqual([1080 * 1920 * 4]);
    expect([...alphas]).toEqual([255]);
    expect(reds).toHaveLength(120);
    // Output frame 60 is source frame 90 (span 2 starts at 3000 ms): luma 16 + 40*4 = 176.
    const expectedRed = Math.round(((176 - 16) * 255) / 219);
    expect(Math.abs((reds[60] ?? 0) - expectedRed)).toBeLessThanOrEqual(2);
    expect(
      Math.abs((reds[59] ?? 0) - Math.round(((16 + 9 * 4 - 16) * 255) / 219)),
    ).toBeLessThanOrEqual(2);
  });

  it('puts the person mask, cut and fitted like the video, into alpha', async () => {
    const source = openSourceFrames(deps(), {
      analysis: analysisFor(clip),
      timeline,
      maskPath: mask,
    });
    if (!source.ok) throw new Error(source.error.message);
    let count = 0;
    for await (const frame of source.value.frames()) {
      if (count === 0) {
        // Cover fit crops the centre of 16:9: the source's left half ends at x = 540.
        expect(pixel(frame, 100, 960)[3]).toBe(255);
        expect(pixel(frame, 1000, 960)[3]).toBe(0);
      }
      count += 1;
    }
    expect(count).toBe(120);
  });

  it('stops ffmpeg when the consumer breaks out early', async () => {
    const source = openSourceFrames(deps(), { analysis: analysisFor(clip), timeline });
    if (!source.ok) throw new Error(source.error.message);
    const widths: number[] = [];
    for await (const frame of source.value.frames()) {
      widths.push(frame.width);
      if (widths.length === 3) break;
    }
    expect(widths).toEqual([1080, 1080, 1080]);
  });

  it('encodes piped RGBA frames + cut audio into a verified reel', async () => {
    const analysis = analysisFor(clip);
    const outPath = join(temp.dir, 'frames reel.mp4');
    const sink = await openReelEncoder(deps(), { analysis, timeline, outPath });
    if (!sink.ok) throw new Error(sink.error.message);
    const source = openSourceFrames(deps(), { analysis, timeline });
    if (!source.ok) throw new Error(source.error.message);
    for await (const frame of source.value.frames()) await sink.value.write(frame.data);
    const closed = await sink.value.close();
    if (!closed.ok) throw new Error(`${closed.error.code}: ${closed.error.message}`);
    expect(existsSync(`${outPath}.part`)).toBe(false);

    const facts = outputFacts(outPath);
    expect(facts.frames).toBe(120);
    expect(Math.abs(facts.audioMs - facts.videoMs)).toBeLessThanOrEqual(frameToMs(1, ntsc));
    const loudness = measureEbur128(outPath);
    expect(loudness.integratedLufs).toBeGreaterThanOrEqual(-15);
    expect(loudness.integratedLufs).toBeLessThanOrEqual(-13);
    expect(loudness.truePeakDbtp).toBeLessThanOrEqual(-1);
    console.info(
      `[encode] frame mode: frames=${String(facts.frames)} videoMs=${String(facts.videoMs)} ` +
        `audioMs=${String(facts.audioMs)} I=${String(loudness.integratedLufs)} LUFS ` +
        `TP=${String(loudness.truePeakDbtp)} dBTP`,
    );
  });

  it('abort() stops the encoder and removes the .part file', async () => {
    const outPath = join(temp.dir, 'aborted frames.mp4');
    const sink = await openReelEncoder(deps(), { analysis: analysisFor(clip), timeline, outPath });
    if (!sink.ok) throw new Error(sink.error.message);
    await sink.value.write(new Uint8Array(1080 * 1920 * 4));
    await sink.value.abort();
    expect(existsSync(`${outPath}.part`)).toBe(false);
    expect(existsSync(outPath)).toBe(false);
  });

  it('rejects a frame of the wrong size (a caller bug)', async () => {
    const outPath = join(temp.dir, 'bad.mp4');
    const sink = await openReelEncoder(deps(), { analysis: analysisFor(clip), timeline, outPath });
    if (!sink.ok) throw new Error(sink.error.message);
    await expect(sink.value.write(new Uint8Array(10))).rejects.toThrow(/bytes/);
    await sink.value.abort();
  });
});
