import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFsFaceTrackReader } from '../../src/adapters/fs-face-track-reader.adapter.js';
import { openSourceFrames, type RgbaFrame } from '../../src/application/open-source-frames.js';
import { ffmpegPresent, ffmpegSync, makeTempDir } from './ffmpeg-env.js';
import { analysisFor, deps, expectAligned, squareClip, timeline } from './square-clips.js';

/*
 * Auto-reframe through real ffmpeg. The clip's white square (the "face") moves right one step
 * per frame; face-track.json follows it. On 9:16 the crop must follow the square, the person
 * mask must stay aligned with the picture on every frame, and each frame's `crop` (computed in
 * JavaScript for render's camera) must match where ffmpeg really cut.
 */

/** Source frame N shows the square from x = 0.38 + 0.004 N to 0.50 + 0.004 N (square-clips). */
const squareLeft = (n: number): number => 0.38 + 0.004 * n;
/** The first lit column of a `width` px picture (geq tests whole pixels), as a fraction. */
const litFrom = (n: number, width = 640): number => Math.ceil(squareLeft(n) * width - 1e-9) / width;
/** Output frame k → source frame (timeline keeps 0–0.5 s and 1.0–2.0 s at 30 fps). */
const sourceFrame = (k: number): number => (k < 15 ? k : k + 15);

function faceTrack(): unknown {
  const samples = Array.from({ length: 60 }, (_, n) => ({
    atMs: Math.round((n * 1000) / 30),
    box: { x: squareLeft(n), y: 0.3, w: 0.12, h: 0.25 },
  }));
  return { version: 1, samples };
}

/** First column in the square's middle row whose channel (0 = red, 3 = alpha) is lit. */
function leftEdge(frame: RgbaFrame, channel = 0): number {
  const y = Math.round(frame.height * 0.42);
  for (let x = 0; x < frame.width; x += 1) {
    if ((frame.data[(y * frame.width + x) * 4 + channel] ?? 0) > 128) return x;
  }
  return -1;
}

describe.skipIf(!ffmpegPresent)('auto-reframe (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip: string;
  let mask: string;
  let track: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    clip = join(temp.dir, 'clip.mkv');
    mask = join(temp.dir, 'mask.mkv');
    track = join(temp.dir, 'face-track.json');
    ffmpegSync(['-f', 'lavfi', '-i', squareClip('640x360', 'yuv420p'), '-c:v', 'ffv1', clip]);
    ffmpegSync(['-f', 'lavfi', '-i', squareClip('480x270', 'gray'), '-c:v', 'ffv1', mask]);
    writeFileSync(track, JSON.stringify(faceTrack()));
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  async function frames(faceTrackPath?: string): Promise<RgbaFrame[]> {
    return (await opened(faceTrackPath)).frames;
  }

  async function opened(faceTrackPath?: string) {
    const source = openSourceFrames(
      { ...deps(), faceTracks: createFsFaceTrackReader() },
      {
        analysis: analysisFor(clip),
        timeline,
        maskPath: mask,
        ...(faceTrackPath === undefined ? {} : { faceTrackPath }),
      },
    );
    if (!source.ok) throw new Error(source.error.message);
    const crops = await source.value.crops();
    const out: RgbaFrame[] = [];
    for await (const frame of source.value.frames()) out.push(frame);
    return { frames: out, crops };
  }

  it('follows the face, keeps the mask aligned and reports the real crop per frame', async () => {
    const all = await frames(track);
    expect(all).toHaveLength(45);
    const xs = all.map((frame) => frame.crop?.x);
    expect(new Set(xs).size).toBeGreaterThan(2); // it moved
    for (const [k, frame] of all.entries()) {
      const crop = frame.crop;
      if (crop === undefined) throw new Error(`frame ${String(k)} has no crop`);
      expect(crop).toMatchObject({ width: 3414, height: 1920 });
      // Picture (640 px source) and mask (480 px file) each land where `crop` says, every frame.
      const n = sourceFrame(k);
      const picture = litFrom(n, 640) * crop.width - crop.x;
      const alpha = litFrom(n, 480) * crop.width - crop.x;
      expect(Math.abs(leftEdge(frame, 0) - picture), `picture ${String(k)}`).toBeLessThanOrEqual(3);
      expect(Math.abs(leftEdge(frame, 3) - alpha), `mask ${String(k)}`).toBeLessThanOrEqual(3);
    }
    for (const k of [0, 15, 44]) expectAligned(all[k] as RgbaFrame);
    // Centred on the square near the end, where the centre crop would have lost it.
    const last = all[44] as RgbaFrame;
    expect(leftEdge(last)).toBeGreaterThan(200);
    expect(leftEdge(last)).toBeLessThan(700);
  });

  it('lists the crops up front exactly as the frames carry them', async () => {
    const run = await opened(track);
    expect(run.crops).toEqual(run.frames.map((frame) => frame.crop));
    expect((await opened()).crops).toBeUndefined();
  });

  it('keeps the centre crop and sends no crop without a face track', async () => {
    const all = await frames();
    expect(all.every((frame) => frame.crop === undefined)).toBe(true);
    // The centre crop of 3414 px starts at 1167: the square starts at 244 / 640 × 3414 − 1167.
    expect(
      Math.abs(leftEdge(all[0] as RgbaFrame) - (litFrom(0) * 3414 - 1167)),
    ).toBeLessThanOrEqual(3);
  });

  it('falls back to the centre crop when face-track.json is missing', async () => {
    const all = await frames(join(temp.dir, 'nope.json'));
    expect(all.every((frame) => frame.crop === undefined)).toBe(true);
  });
});
