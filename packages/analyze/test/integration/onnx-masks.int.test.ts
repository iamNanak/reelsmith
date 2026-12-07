// The ONNX masker and face tracker on a golden clip: same mask format as Apple Vision (size,
// one frame per grid frame), a person in it, a valid face track, and a clean abort.
// Skips without ffmpeg, the ONNX models in models/ or the golden clip.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeProcessRunner, createNodeWorkFs } from '@reelsmith/platform';
import { FaceTrackSchema, type Analysis } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeMediaProbe } from '../../src/adapters/ffmpeg.adapter.js';
import { createFsModelStore } from '../../src/adapters/fs-model-store.adapter.js';
import { createOnnxFaceTracker } from '../../src/adapters/onnx-face-tracker.adapter.js';
import { createOnnxMasker } from '../../src/adapters/onnx-masker.adapter.js';
import { createOnnxModelLoader } from '../../src/adapters/onnx-runtime.adapter.js';
import { expectedMaskFrames, maskGeometry } from '../../src/domain/mask-geometry.js';
import { buildMediaInfo } from '../../src/domain/media-info.js';
import { bin, clip, model, modelsDir } from './env.js';

const runner = createNodeProcessRunner();
const ffmpeg = bin.ffmpeg ?? 'ffmpeg';
const ffprobe = bin.ffprobe ?? 'ffprobe';
const fs = createNodeWorkFs();
const models = createFsModelStore({ dirs: [modelsDir] });
const loader = createOnnxModelLoader();
const masker = createOnnxMasker({ runner, ffmpeg, ffprobe, models, loader, fs });
const tracker = createOnnxFaceTracker({ runner, ffmpeg, models, loader, fs });
const input = clip('talking-head-01', 'webm');
const ready =
  bin.ffmpeg !== undefined &&
  bin.ffprobe !== undefined &&
  input !== undefined &&
  model('mediapipe-selfie-segmentation.onnx') !== undefined &&
  model('blazeface-short-range.onnx') !== undefined;
let dir = '';
let media: Analysis['media'];

async function probeMedia(path: string): Promise<Analysis['media']> {
  const facts = await createFfprobeMediaProbe({ runner, ffprobe }).probe({ path });
  if (!facts.ok) throw new Error(facts.error.message);
  const info = buildMediaInfo({ path, facts: facts.value, file: { sizeBytes: 1, sha256: 'a' } });
  if (!info.ok) throw new Error(info.error.message);
  return info.value;
}

function maskFacts(path: string): number[] {
  const out = execFileSync(ffprobe, [
    ...['-v', 'error', '-count_frames', '-select_streams', 'v:0'],
    ...['-show_entries', 'stream=width,height,nb_read_frames', '-of', 'csv=p=0', path],
  ]);
  return out.toString().trim().split(',').map(Number);
}

/** Share of pixels at or above 128, over one frame per second. */
function personShare(path: string): number {
  const args = ['-v', 'error', '-i', path, '-vf', 'fps=1', '-pix_fmt', 'gray', '-f', 'rawvideo'];
  const gray = execFileSync(ffmpeg, [...args, '-'], { maxBuffer: 1024 * 1024 * 1024 });
  let person = 0;
  for (const value of gray) if (value >= 128) person += 1;
  return person / gray.length;
}

describe.skipIf(!ready)('ONNX masks and face track on talking-head-01', () => {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'rs-onnx-'));
    media = await probeMedia(input ?? '');
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes a person mask in the Apple Vision format with a person in it', async () => {
    const outDir = join(dir, 'mask');
    const result = await masker.mask({ input: input ?? '', outDir, media });
    expect(result).toEqual({ ok: true, value: 'ready' });
    const [width, height, frames] = maskFacts(join(outDir, 'person-mask.mkv'));
    const size = maskGeometry(media);
    expect([width, height]).toEqual([size.width, size.height]);
    const grid = expectedMaskFrames({
      durationMs: media.durationMs,
      frameRate: media.frameRate ?? { num: 30, den: 1 },
    });
    expect(Math.abs((frames ?? 0) - grid)).toBeLessThanOrEqual(1);
    expect(personShare(join(outDir, 'person-mask.mkv'))).toBeGreaterThan(0.05);
  }, 300_000);

  it('writes a schema-valid face track with a face on most samples', async () => {
    const outDir = join(dir, 'faces');
    const result = await tracker.track({ input: input ?? '', outDir, media });
    expect(result).toEqual({ ok: true, value: 'ready' });
    const json: unknown = JSON.parse(readFileSync(join(outDir, 'face-track.json'), 'utf8'));
    const track = FaceTrackSchema.parse(json);
    expect(track.samples.length).toBeGreaterThan(media.durationMs / 100 - 2);
    const seen = track.samples.filter((sample) => sample.box !== undefined);
    expect(seen.length / track.samples.length).toBeGreaterThan(0.8);
    const first = seen[0]?.box;
    expect(first?.w).toBeGreaterThan(0.05);
  }, 300_000);

  it('aborting mid-mask stops everything and leaves no file', async () => {
    const outDir = join(dir, 'abort');
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, 500);
    const result = await masker.mask({
      input: input ?? '',
      outDir,
      media,
      signal: controller.signal,
    });
    expect(!result.ok && result.error.code).toBe('ABORTED');
    expect(existsSync(join(outDir, 'person-mask.mkv'))).toBe(false);
  });
});
