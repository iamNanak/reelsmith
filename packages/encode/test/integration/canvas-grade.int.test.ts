import { join } from 'node:path';
import { canvasSize, CanvasSchema, type Grade, type Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeSourceReel } from '../../src/application/encode-source-reel.js';
import { openReelEncoder } from '../../src/application/open-reel-encoder.js';
import { openSourceFrames, type RgbaFrame } from '../../src/application/open-source-frames.js';
import { filter, FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import { ffmpegPresent, ffmpegSync, lavfi, makeTempDir } from './ffmpeg-env.js';
import { analysisOf, keepRender, reelDeps, videoFacts } from './reel-fixtures.js';

const rate = { num: 30, den: 1 };
const SECONDS = 3;
const shape = { width: 1280, height: 720, seconds: SECONDS, hasAudio: true, rate };
const timeline: Timeline = {
  durationMs: 2000,
  segments: [
    { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
    { sourceStartMs: 2000, sourceEndMs: 3000, outputStartMs: 1000 },
  ],
  words: [],
};

function makeClip(path: string, picture: string): void {
  const tone = '0.05*sin(2*PI*300*t)*(0.6+0.4*sin(2*PI*3*t))';
  ffmpegSync([
    ...['-f', 'lavfi', '-i', picture],
    ...['-f', 'lavfi', '-i', lavfi('aevalsrc', { exprs: `${tone}|${tone}`, s: 48000, d: SECONDS })],
    ...['-c:v', 'ffv1', '-c:a', 'pcm_s16le', '-color_primaries', 'bt709'],
    ...['-color_trc', 'bt709', '-colorspace', 'bt709', path],
  ]);
}

const testCard = new FilterGraphBuilder()
  .chain({
    filters: [
      filter('testsrc2', { s: '1280x720', r: 30, d: SECONDS }),
      filter('format', ['yuv420p']),
    ],
  })
  .build();
/** Soft mid-tone colours (sky blue → tan), where a grade shows best. */
const gradient = new FilterGraphBuilder()
  .chain({
    filters: [
      filter('gradients', {
        s: '1280x720',
        r: 30,
        d: SECONDS,
        c0: '0x5d7fa3',
        c1: '0xd2a77f',
        nb_colors: 2,
        speed: 0.01,
      }),
      filter('format', ['yuv420p']),
    ],
  })
  .build();
const midGrey = lavfi('color', { c: '0x808080', s: '1280x720', r: 30, d: SECONDS });

async function firstFrame(clip: string, grade?: Grade): Promise<RgbaFrame> {
  const source = openSourceFrames(reelDeps(), {
    analysis: analysisOf(clip, shape),
    timeline,
    canvas: '1:1',
    ...(grade === undefined ? {} : { grade }),
  });
  if (!source.ok) throw new Error(source.error.code);
  for await (const frame of source.value.frames()) return frame;
  throw new Error('no frames');
}

const centre = (frame: RgbaFrame): number[] => {
  const at = ((frame.height >> 1) * frame.width + (frame.width >> 1)) * 4;
  return [...frame.data.subarray(at, at + 3)];
};

describe.skipIf(!ffmpegPresent)('canvases and colour grades (real ffmpeg + VideoToolbox)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let card: string;
  let grey: string;
  let soft: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    card = join(temp.dir, 'card.mkv');
    grey = join(temp.dir, 'grey.mkv');
    makeClip(card, testCard);
    makeClip(grey, midGrey);
    soft = join(temp.dir, 'soft.mkv');
    makeClip(soft, gradient);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it.each(CanvasSchema.options)('source mode encodes and verifies a %s reel', async (canvas) => {
    const outPath = join(temp.dir, `reel-${canvas.replace(':', 'x')}.mp4`);
    const result = await encodeSourceReel(reelDeps(), {
      sourcePath: card,
      frameRate: rate,
      timeline,
      outPath,
      canvas,
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    expect(videoFacts(outPath)).toEqual({ ...canvasSize(canvas), frames: 60 });
    keepRender(outPath, `canvas-${canvas.replace(':', 'x')}`);
  });

  it('frame mode: 1:1 source frames in, verified 1:1 reel out', async () => {
    const analysis = analysisOf(card, shape);
    const source = openSourceFrames(reelDeps(), { analysis, timeline, canvas: '1:1' });
    const outPath = join(temp.dir, 'frames-1x1.mp4');
    const sink = await openReelEncoder(reelDeps(), { analysis, timeline, outPath, canvas: '1:1' });
    if (!source.ok || !sink.ok) throw new Error('open failed');
    for await (const frame of source.value.frames()) {
      expect([frame.width, frame.height]).toEqual([1080, 1080]);
      await sink.value.write(frame.data);
    }
    const closed = await sink.value.close();
    expect(closed.ok).toBe(true);
    expect(videoFacts(outPath)).toEqual({ width: 1080, height: 1080, frames: 60 });
  });

  it('frame mode rejects a frame of the wrong canvas size', async () => {
    const analysis = analysisOf(card, shape);
    const outPath = join(temp.dir, 'wrong-size.mp4');
    const sink = await openReelEncoder(reelDeps(), { analysis, timeline, outPath, canvas: '16:9' });
    if (!sink.ok) throw new Error(sink.error.code);
    await expect(sink.value.write(new Uint8Array(1080 * 1080 * 4))).rejects.toThrow(
      `expected ${String(1920 * 1080 * 4)}`,
    );
    await sink.value.abort();
  });

  it('the warm LUT lifts red and lowers blue; strength 0.5 lands halfway', async () => {
    const plain = centre(await firstFrame(grey));
    const neutral = centre(await firstFrame(grey, { lutId: 'neutral', strength: 1 }));
    const warm = centre(await firstFrame(grey, { lutId: 'warm', strength: 1 }));
    const half = centre(await firstFrame(grey, { lutId: 'warm', strength: 0.5 }));
    console.info(
      `[encode] grade centre RGB plain=${String(plain)} neutral=${String(neutral)} ` +
        `warm=${String(warm)} warm@0.5=${String(half)}`,
    );
    neutral.forEach((v, i) => {
      expect(Math.abs(v - (plain[i] ?? 0))).toBeLessThanOrEqual(1);
    });
    const [r = 0, , b = 0] = warm;
    expect(r - (plain[0] ?? 0)).toBeGreaterThanOrEqual(5);
    expect((plain[2] ?? 0) - b).toBeGreaterThanOrEqual(5);
    half.forEach((v, i) => {
      expect(Math.abs(v - ((plain[i] ?? 0) + (warm[i] ?? 0)) / 2)).toBeLessThanOrEqual(1.5);
    });
  });

  it('source mode grades the picture (stills kept when REELSMITH_KEEP_RENDERS is set)', async () => {
    for (const [name, grade] of [
      ['ungraded', undefined],
      ['warm', { lutId: 'warm', strength: 1 }],
    ] as const) {
      const outPath = join(temp.dir, `grade-${name}.mp4`);
      const result = await encodeSourceReel(reelDeps(), {
        sourcePath: soft,
        frameRate: rate,
        timeline,
        outPath,
        canvas: '16:9',
        ...(grade === undefined ? {} : { grade }),
      });
      if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
      expect(videoFacts(outPath)).toEqual({ width: 1920, height: 1080, frames: 60 });
      keepRender(outPath, `grade-${name}-16x9`);
    }
  });

  it('an unknown lutId is a typed LUT_UNKNOWN result, never an exception', async () => {
    const analysis = analysisOf(card, shape);
    const grade = { lutId: 'wram', strength: 1 };
    const frames = openSourceFrames(reelDeps(), { analysis, timeline, grade });
    expect(frames.ok ? undefined : frames.error.code).toBe('LUT_UNKNOWN');
    const reel = await encodeSourceReel(reelDeps(), {
      sourcePath: card,
      frameRate: rate,
      timeline,
      outPath: join(temp.dir, 'never.mp4'),
      grade,
    });
    expect(reel.ok ? undefined : reel.error).toMatchObject({
      code: 'LUT_UNKNOWN',
      message: 'There is no colour look (LUT) "wram". Did you mean "warm"?',
    });
  });
});
