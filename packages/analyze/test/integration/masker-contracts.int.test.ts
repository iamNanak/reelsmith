// The Masker and FaceTracker contracts against the real adapters, on a small synthetic clip.
// Apple Vision skips off macOS, without the built helper, or with REELSMITH_SKIP_VISION=1
// (real Vision hangs on CI's virtual Macs); ONNX skips without its models in models/.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeProcessRunner, createNodeWorkFs } from '@reelsmith/platform';
import type { Analysis } from '@reelsmith/schema';
import { afterAll, beforeAll, describe } from 'vitest';
import { createAppleVisionMasker } from '../../src/adapters/apple-vision-masker.adapter.js';
import { createFfprobeMediaProbe } from '../../src/adapters/ffmpeg.adapter.js';
import { createFsModelStore } from '../../src/adapters/fs-model-store.adapter.js';
import { createOnnxFaceTracker } from '../../src/adapters/onnx-face-tracker.adapter.js';
import { createOnnxMasker } from '../../src/adapters/onnx-masker.adapter.js';
import { createOnnxModelLoader } from '../../src/adapters/onnx-runtime.adapter.js';
import { buildMediaInfo } from '../../src/domain/media-info.js';
import type { MaskRequest } from '../../src/ports/support.port.js';
import { faceTrackerContract } from '../contract/face.contract.js';
import { maskerContract } from '../contract/support.contract.js';
import { bin, model, modelsDir, visionHelper } from './env.js';
import { makeClip } from './fake-helpers.js';

const runner = createNodeProcessRunner();
const ffmpeg = bin.ffmpeg ?? 'ffmpeg';
const ffprobe = bin.ffprobe ?? 'ffprobe';
const fs = createNodeWorkFs();
const hasFfmpeg = bin.ffmpeg !== undefined && bin.ffprobe !== undefined;
const visionAllowed = process.env.REELSMITH_SKIP_VISION === undefined;
const onnxModels = createFsModelStore({ dirs: [modelsDir] });
const loader = createOnnxModelLoader();
const hasSelfie = model('mediapipe-selfie-segmentation.onnx') !== undefined;
const hasFace = model('blazeface-short-range.onnx') !== undefined;

const dir = mkdtempSync(join(tmpdir(), 'rs-contracts-'));
// The request is read lazily by each contract test, after beforeAll has made the clip.
const req = {} as { -readonly [K in keyof MaskRequest]: MaskRequest[K] };

beforeAll(async () => {
  if (!hasFfmpeg) return;
  const clip = makeClip({ ffmpeg, path: join(dir, 'clip.mp4'), seconds: 1, size: '320x240' });
  req.input = clip;
  req.outDir = join(dir, 'out');
  req.media = await probeMedia(clip);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function probeMedia(path: string): Promise<Analysis['media']> {
  const facts = await createFfprobeMediaProbe({ runner, ffprobe }).probe({ path });
  if (!facts.ok) throw new Error(facts.error.message);
  const info = buildMediaInfo({ path, facts: facts.value, file: { sizeBytes: 1, sha256: 'a' } });
  if (!info.ok) throw new Error(info.error.message);
  return info.value;
}

describe.skipIf(!hasFfmpeg || visionHelper === undefined || !visionAllowed)(
  'AppleVisionMasker contract',
  () => {
    maskerContract(
      () => createAppleVisionMasker({ runner, ffmpeg, ffprobe, helper: visionHelper ?? '', fs }),
      req,
    );
  },
);

describe.skipIf(!hasFfmpeg || !hasSelfie)('OnnxMasker contract', () => {
  maskerContract(
    () => createOnnxMasker({ runner, ffmpeg, ffprobe, models: onnxModels, loader, fs }),
    req,
  );
});

describe.skipIf(!hasFfmpeg || !hasFace)('OnnxFaceTracker contract', () => {
  faceTrackerContract(
    () => createOnnxFaceTracker({ runner, ffmpeg, models: onnxModels, loader, fs }),
    req,
  );
});
