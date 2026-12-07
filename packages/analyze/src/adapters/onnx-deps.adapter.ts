import { createNodeProcessRunner, createNodeWorkFs, findBinary } from '@reelsmith/platform';
import type { FaceTracker } from '../ports/face.port.js';
import type { Masker } from '../ports/support.port.js';
import { createFsModelStore } from './fs-model-store.adapter.js';
import { defaultModelDirs } from './node-deps.adapter.js';
import { createOnnxFaceTracker } from './onnx-face-tracker.adapter.js';
import { createOnnxMasker } from './onnx-masker.adapter.js';
import { createOnnxModelLoader } from './onnx-runtime.adapter.js';

export interface OnnxAdapterOptions {
  /** Where the ONNX models are looked for (default: defaultModelDirs()). */
  readonly modelDirs?: readonly string[];
}

export interface OnnxAdapters {
  /** Person masks on any OS; writes the same person-mask.mkv as the Apple Vision masker. */
  readonly masker: Masker;
  /** face-track.json for AnalyzeDeps.faces. */
  readonly faces: FaceTracker;
}

/**
 * ONNX Runtime adapters (MediaPipe selfie segmentation and BlazeFace) for the composition
 * root to wire into AnalyzeDeps. Missing models or runtime show up when they run, as warnings.
 */
export async function createNodeOnnxAdapters(
  options: OnnxAdapterOptions = {},
): Promise<OnnxAdapters> {
  const runner = createNodeProcessRunner();
  const ffmpeg = (await findBinary('ffmpeg')) ?? 'ffmpeg';
  const ffprobe = (await findBinary('ffprobe')) ?? 'ffprobe';
  const models = createFsModelStore({ dirs: options.modelDirs ?? defaultModelDirs() });
  const loader = createOnnxModelLoader();
  const fs = createNodeWorkFs();
  return {
    masker: createOnnxMasker({ runner, ffmpeg, ffprobe, models, loader, fs }),
    faces: createOnnxFaceTracker({ runner, ffmpeg, models, loader, fs }),
  };
}
