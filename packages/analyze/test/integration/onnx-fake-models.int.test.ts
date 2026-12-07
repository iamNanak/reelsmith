// The ONNX masker and face tracker with real ffmpeg on both sides and fake models in the
// middle, so the pipeline, failure mapping and file output are tested without model files.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeProcessRunner, createNodeWorkFs } from '@reelsmith/platform';
import { engineError, err, FaceTrackSchema, ok, type Analysis } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeMediaProbe } from '../../src/adapters/ffmpeg.adapter.js';
import { createOnnxFaceTracker } from '../../src/adapters/onnx-face-tracker.adapter.js';
import { createOnnxMasker } from '../../src/adapters/onnx-masker.adapter.js';
import { createFakeModelStore } from '../../src/adapters/support.adapter.js';
import { buildMediaInfo } from '../../src/domain/media-info.js';
import type { TensorModel, TensorModelLoader } from '../../src/ports/tensor-model.port.js';
import { bin } from './env.js';
import { makeClip } from './fake-helpers.js';

const runner = createNodeProcessRunner();
const ffmpeg = bin.ffmpeg ?? 'ffmpeg';
const ffprobe = bin.ffprobe ?? 'ffprobe';
const fs = createNodeWorkFs();
const models = createFakeModelStore({
  'mediapipe-selfie-segmentation': '/fake/selfie.onnx',
  'blazeface-short-range': '/fake/face.onnx',
});
let dir = '';
let clip = '';
let media: Analysis['media'];

/** A model that answers every frame the same way, or fails on the given call. */
function fakeLoader(outputs: Record<string, Float32Array>, failOnCall?: number): TensorModelLoader {
  let calls = 0;
  const model: TensorModel = {
    run: () => {
      calls += 1;
      return Promise.resolve(
        calls === failOnCall ? err(engineError('MODEL_FAILED', 'fake failure')) : ok(outputs),
      );
    },
    release: () => Promise.resolve(),
  };
  return { load: () => Promise.resolve(ok(model)) };
}

/** BlazeFace output with one confident detection at anchor 0 (a box in the top-left corner). */
function faceOutputs(): Record<string, Float32Array> {
  const regressors = new Float32Array(896 * 16);
  regressors.set([12, 12, 32, 32]);
  const classificators = new Float32Array(896).fill(-10);
  classificators[0] = 5;
  return { regressors, classificators };
}

const alphas = new Float32Array(256 * 256).fill(1);
const masker = (loader: TensorModelLoader) =>
  createOnnxMasker({ runner, ffmpeg, ffprobe, models, loader, fs });
const tracker = (loader: TensorModelLoader) =>
  createOnnxFaceTracker({ runner, ffmpeg, models, loader, fs });

describe.skipIf(bin.ffmpeg === undefined || bin.ffprobe === undefined)(
  'ONNX adapters with fake models',
  () => {
    beforeAll(async () => {
      dir = mkdtempSync(join(tmpdir(), 'rs-onnx-fake-'));
      clip = makeClip({ ffmpeg, path: join(dir, 'clip.mp4'), seconds: 2, size: '320x240' });
      const facts = await createFfprobeMediaProbe({ runner, ffprobe }).probe({ path: clip });
      if (!facts.ok) throw new Error(facts.error.message);
      const info = buildMediaInfo({
        path: clip,
        facts: facts.value,
        file: { sizeBytes: 1, sha256: 'a' },
      });
      if (!info.ok) throw new Error(info.error.message);
      media = info.value;
    });
    afterAll(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('writes a full person mask when the model says person everywhere', async () => {
      const outDir = join(dir, 'full');
      const result = await masker(fakeLoader({ alphas })).mask({ input: clip, outDir, media });
      expect(result).toEqual({ ok: true, value: 'ready' });
      expect(existsSync(join(outDir, 'person-mask.mkv'))).toBe(true);
    });

    it('maps a model failure mid-clip to MASK_FAILED and leaves no file', async () => {
      const outDir = join(dir, 'fail');
      const result = await masker(fakeLoader({ alphas }, 10)).mask({ input: clip, outDir, media });
      expect(!result.ok && result.error.code).toBe('MASK_FAILED');
      expect(!result.ok && result.error.message).toContain('fake failure');
      expect(existsSync(join(outDir, 'person-mask.mkv'))).toBe(false);
    });

    it('maps a model with the wrong output to MASK_FAILED', async () => {
      const outDir = join(dir, 'wrong');
      const loader = fakeLoader({ other: new Float32Array(4) });
      const result = await masker(loader).mask({ input: clip, outDir, media });
      expect(!result.ok && result.error.code).toBe('MASK_FAILED');
    });

    it('writes face-track.json with the detection mapped back onto the frame', async () => {
      const outDir = join(dir, 'faces');
      const result = await tracker(fakeLoader(faceOutputs())).track({ input: clip, outDir, media });
      expect(result).toEqual({ ok: true, value: 'ready' });
      const track = FaceTrackSchema.parse(
        JSON.parse(readFileSync(join(outDir, 'face-track.json'), 'utf8')),
      );
      expect(track.samples).toHaveLength(20);
      // 320x240 letterboxes to 128x96 with 16 px on top: the 32 px box covers 1/4 x 1/6.
      expect(track.samples[0]?.box).toEqual({ x: 0, y: 0, w: 0.25, h: 16 / 96 });
    });

    it("answers 'none' and writes no file when no face is seen", async () => {
      const outDir = join(dir, 'no-face');
      const empty = {
        regressors: new Float32Array(896 * 16),
        classificators: new Float32Array(896).fill(-10),
      };
      const result = await tracker(fakeLoader(empty)).track({ input: clip, outDir, media });
      expect(result).toEqual({ ok: true, value: 'none' });
      expect(existsSync(join(outDir, 'face-track.json'))).toBe(false);
    });

    it('maps a model failure to FACE_TRACK_FAILED', async () => {
      const outDir = join(dir, 'face-fail');
      const result = await tracker(fakeLoader(faceOutputs(), 3)).track({
        input: clip,
        outDir,
        media,
      });
      expect(!result.ok && result.error.code).toBe('FACE_TRACK_FAILED');
    });

    it('maps an unreadable clip to FACE_TRACK_FAILED', async () => {
      const outDir = join(dir, 'face-missing');
      const input = join(dir, 'missing.mp4');
      const result = await tracker(fakeLoader(faceOutputs())).track({ input, outDir, media });
      expect(!result.ok && result.error.code).toBe('FACE_TRACK_FAILED');
    });
  },
);
