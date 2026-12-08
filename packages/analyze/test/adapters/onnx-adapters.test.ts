// The ONNX masker and face tracker before any process runs: every early failure is a Result.
import type { ProcessRunner } from '@reelsmith/platform';
import { engineError, err, type Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createOnnxFaceTracker } from '../../src/adapters/onnx-face-tracker.adapter.js';
import { createOnnxMasker } from '../../src/adapters/onnx-masker.adapter.js';
import { createFakeModelStore } from '../../src/adapters/support.adapter.js';
import type { TensorModelLoader } from '../../src/ports/tensor-model.port.js';

const media: Analysis['media'] = {
  path: '/clips/long.mov',
  sha256: 'a'.repeat(64),
  sizeBytes: 1,
  durationMs: 180_000,
  width: 1080,
  height: 1920,
  rotation: 0,
  fps: 30,
  frameRate: { num: 30, den: 1 },
  isVfr: false,
  hasAudio: true,
  colour: { transfer: 'sdr' },
};
const req = { input: media.path, outDir: '/work/an-1', media };
const MODELS = {
  'mediapipe-selfie-segmentation': '/models/selfie.onnx',
  'blazeface-short-range': '/models/face.onnx',
};

function setup(options: { models?: Record<string, string>; freeBytes?: number } = {}) {
  const spawned: string[] = [];
  const runner: ProcessRunner = {
    run: () => Promise.reject(new Error('not expected')),
    spawn: (cmd) => {
      spawned.push(cmd.file);
      throw new Error('not expected');
    },
    spawnFrames: (cmd) => {
      spawned.push(cmd.file);
      throw new Error('not expected');
    },
  };
  const loader: TensorModelLoader = {
    load: () => Promise.resolve(err(engineError('TOOL_MISSING', 'no runtime', 'reinstall'))),
  };
  const fs = {
    ensureDir: () => Promise.resolve(),
    freeBytes: () => Promise.resolve(options.freeBytes ?? 10e9),
    remove: () => Promise.resolve(),
    writeFileAtomic: () => Promise.resolve(),
  };
  const models = createFakeModelStore(options.models ?? MODELS);
  const deps = { runner, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', models, loader, fs };
  return { masker: createOnnxMasker(deps), tracker: createOnnxFaceTracker(deps), spawned };
}

describe('OnnxMasker before any process runs', () => {
  it('passes MODEL_MISSING through when the model is not downloaded', async () => {
    const { masker, spawned } = setup({ models: {} });
    const result = await masker.mask(req);
    expect(!result.ok && result.error.code).toBe('MODEL_MISSING');
    expect(spawned).toEqual([]);
  });

  it('passes TOOL_MISSING through when ONNX Runtime cannot load', async () => {
    const { masker, spawned } = setup();
    const result = await masker.mask(req);
    expect(!result.ok && result.error).toMatchObject({ code: 'TOOL_MISSING', hint: 'reinstall' });
    expect(spawned).toEqual([]);
  });

  it('fails soft with DISK_FULL when a 180 s mask would not fit', async () => {
    const { masker } = setup({ freeBytes: 100_000_000 });
    const result = await masker.mask(req);
    expect(!result.ok && result.error.code).toBe('DISK_FULL');
  });

  it('reports FRAME_RATE_UNKNOWN when the media has no frame grid', async () => {
    const { masker } = setup();
    const gridless: Analysis['media'] = { ...media };
    delete (gridless as { frameRate?: unknown }).frameRate;
    const result = await masker.mask({ ...req, media: gridless });
    expect(!result.ok && result.error.code).toBe('FRAME_RATE_UNKNOWN');
  });
});

describe('OnnxFaceTracker before any process runs', () => {
  it('passes MODEL_MISSING through when the model is not downloaded', async () => {
    const { tracker, spawned } = setup({ models: {} });
    const result = await tracker.track(req);
    expect(!result.ok && result.error.code).toBe('MODEL_MISSING');
    expect(spawned).toEqual([]);
  });

  it('passes TOOL_MISSING through when ONNX Runtime cannot load', async () => {
    const { tracker } = setup();
    const result = await tracker.track(req);
    expect(!result.ok && result.error.code).toBe('TOOL_MISSING');
  });
});
