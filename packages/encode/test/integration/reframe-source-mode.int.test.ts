import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFsFaceTrackReader } from '../../src/adapters/fs-face-track-reader.adapter.js';
import {
  encodeSourceReel,
  type SourceReelRequest,
} from '../../src/application/encode-source-reel.js';
import { openSourceFrames } from '../../src/application/open-source-frames.js';
import { ffmpegBytes, ffmpegPresent, ffmpegSync, makeTempDir } from './ffmpeg-env.js';
import { analysisFor, deps, squareClip, timeline } from './square-clips.js';

/*
 * The plan's `reframe` in source mode (encodeSourceReel, no render pass) through real ffmpeg
 * and the OS H.264 encoder. The clip's white square (the "face") drifts right; on 9:16 the
 * source-mode reel must put it where frame mode does (`face`), or where the centre crop does
 * (`center`), and a face reframe without a face track must say so.
 */

const W = 1080;
const H = 1920;
const LAST = 44;
const squareLeft = (n: number): number => 0.38 + 0.004 * n;

function faceTrack(): unknown {
  const samples = Array.from({ length: 60 }, (_, n) => ({
    atMs: Math.round((n * 1000) / 30),
    box: { x: squareLeft(n), y: 0.3, w: 0.12, h: 0.25 },
  }));
  return { version: 1, samples };
}

/** First lit column in the square's middle row of an RGBA picture W px wide. */
function leftEdge(data: Uint8Array): number {
  const y = Math.round(H * 0.42);
  for (let x = 0; x < W; x += 1) if ((data[(y * W + x) * 4] ?? 0) > 128) return x;
  return -1;
}

/** Output frame `n` of an encoded reel, decoded to RGBA. */
function reelFrame(path: string, n: number): Uint8Array {
  const pick = `select=eq(n\\,${String(n)})`;
  return ffmpegBytes([
    '-i',
    path,
    '-vf',
    pick,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    'pipe:1',
  ]);
}

describe.skipIf(!ffmpegPresent)('reframe in source mode (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip: string;
  let track: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    clip = join(temp.dir, 'clip.mkv');
    track = join(temp.dir, 'face-track.json');
    ffmpegSync(['-f', 'lavfi', '-i', squareClip('640x360', 'yuv420p'), '-c:v', 'ffv1', clip]);
    writeFileSync(track, JSON.stringify(faceTrack()));
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  async function sourceReel(name: string, req: Partial<SourceReelRequest>) {
    const outPath = join(temp.dir, `${name}.mp4`);
    const codes: string[] = [];
    const result = await encodeSourceReel(
      { ...deps(), faceTracks: createFsFaceTrackReader() },
      {
        sourcePath: clip,
        frameRate: { num: 30, den: 1 },
        timeline,
        outPath,
        ...req,
        // The synthetic clip is a square on flat black: output QA rightly sees bars.
        onWarning: (w) => {
          if (w.code !== 'OUTPUT_LETTERBOX') codes.push(w.code);
        },
      },
    );
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    return { edge: leftEdge(reelFrame(outPath, LAST)), codes };
  }

  async function frameModeEdge(): Promise<number> {
    const source = openSourceFrames(
      { ...deps(), faceTracks: createFsFaceTrackReader() },
      { analysis: analysisFor(clip), timeline, faceTrackPath: track },
    );
    if (!source.ok) throw new Error(source.error.message);
    let k = 0;
    for await (const frame of source.value.frames()) {
      if (k === LAST) return leftEdge(frame.data);
      k += 1;
    }
    throw new Error('frame mode ran short');
  }

  it('follows the face like frame mode does (reframe absent = face)', async () => {
    const reel = await sourceReel('face', { faceTrackPath: track });

    expect(reel.codes).toEqual([]);
    expect(Math.abs(reel.edge - (await frameModeEdge()))).toBeLessThanOrEqual(4);
    expect(reel.edge).toBeGreaterThan(200);
  });

  it('keeps the centre crop for center, quietly', async () => {
    const reel = await sourceReel('center', { faceTrackPath: track, reframe: 'center' });

    expect(reel.codes).toEqual([]);
    // Source frame 59 (output 44): the square starts at 0.616 × 3414 − 1167 ≈ 936 px.
    expect(
      Math.abs(reel.edge - (Math.ceil(squareLeft(59) * 640) / 640) * 3414 + 1167),
    ).toBeLessThanOrEqual(4);
  });

  it('warns and keeps the centre crop when face is asked for without a face track', async () => {
    const reel = await sourceReel('no-track', { reframe: 'face' });

    expect(reel.codes).toEqual(['REFRAME_NO_FACE_TRACK']);
    const centre = await sourceReel('center-only', { reframe: 'center' });
    expect(Math.abs(reel.edge - centre.edge)).toBeLessThanOrEqual(2);
  });
});
