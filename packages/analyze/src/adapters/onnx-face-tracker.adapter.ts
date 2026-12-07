import { join } from 'node:path';
import type { ProcessRunner, WorkFs } from '@reelsmith/platform';
import {
  engineError,
  err,
  FaceTrackSchema,
  ok,
  type EngineError,
  type FaceBox,
  type Result,
} from '@reelsmith/schema';
import {
  buildFaceTrack,
  FACE_FRAME_BYTES,
  FACE_TRACK_FILE,
  faceDecodeArgs,
  letterboxFor,
  type Letterbox,
} from '../domain/face-track.js';
import { createFrameChunker } from '../domain/frame-chunker.js';
import type { FaceTracker, FaceTrackRequest } from '../ports/face.port.js';
import type { ModelStore } from '../ports/model-store.port.js';
import type { TensorModelLoader } from '../ports/tensor-model.port.js';
import {
  detectFace,
  loadFaceDetectors,
  releaseFaceDetectors,
  type FaceDetectors,
} from './face-detectors.js';
import { FFMPEG_INSTALL, toolError } from './tool-error.js';

export interface OnnxFaceTrackerDeps {
  readonly runner: ProcessRunner;
  readonly ffmpeg: string;
  /** Finds the verified BlazeFace models (MODEL_MISSING with a download hint; long range optional). */
  readonly models: ModelStore;
  readonly loader: TensorModelLoader;
  readonly fs: Pick<WorkFs, 'ensureDir' | 'writeFileAtomic'>;
}

type FaceStatus = 'none' | 'ready' | 'unavailable';
const FRAME_BYTES = FACE_FRAME_BYTES;
const ABORTED = engineError('ABORTED', 'Analysis was cancelled.');

/**
 * The main face, ten times a second, with MediaPipe BlazeFace through ONNX Runtime: ffmpeg
 * decodes stacked 256 and 128 letterboxed samples, short range (and long range for wide shots, when it is
 * downloaded) runs in process, and the boxes (fractions of the upright frame) go to
 * `<outDir>/face-track.json`.
 */
export function createOnnxFaceTracker(deps: OnnxFaceTrackerDeps): FaceTracker {
  return { track: (req) => trackClip(deps, req) };
}

async function trackClip(
  deps: OnnxFaceTrackerDeps,
  req: FaceTrackRequest,
): Promise<Result<FaceStatus, EngineError>> {
  const detectors = await loadFaceDetectors(deps.models, deps.loader);
  if (!detectors.ok) return detectors;
  const boxes = await detectAll(deps, req, detectors.value).finally(() =>
    releaseFaceDetectors(detectors.value),
  );
  if (!boxes.ok) return boxes;
  const { track, status } = buildFaceTrack(boxes.value, req.media.durationMs);
  if (status === 'none') return ok('none');
  const checked = FaceTrackSchema.safeParse(track);
  if (!checked.success) {
    return err(engineError('FACE_TRACK_FAILED', `Face track is invalid: ${checked.error.message}`));
  }
  await deps.fs.ensureDir(req.outDir);
  await deps.fs.writeFileAtomic(join(req.outDir, FACE_TRACK_FILE), JSON.stringify(checked.data));
  return ok('ready');
}

/** One box (or none) per sampled frame, in order. */
async function detectAll(
  deps: OnnxFaceTrackerDeps,
  req: FaceTrackRequest,
  detectors: FaceDetectors,
): Promise<Result<(FaceBox | undefined)[], EngineError>> {
  const display = { width: req.media.width, height: req.media.height };
  const args = faceDecodeArgs({ input: req.input, display, durationMs: req.media.durationMs });
  const stop = new AbortController();
  const relay = () => {
    stop.abort();
  };
  req.signal?.addEventListener('abort', relay, { once: true });
  const decoder = deps.runner.spawn({ file: deps.ffmpeg, args }, { signal: stop.signal });
  const read = await readBoxes(decoder.stdout, detectors, letterboxFor(display)).catch(
    (cause: unknown) =>
      err(engineError('FACE_TRACK_FAILED', `Reading frames failed: ${String(cause)}`)),
  );
  if (!read.ok) stop.abort();
  const exit = await decoder.done();
  req.signal?.removeEventListener('abort', relay);
  if (req.signal?.aborted === true) return err(ABORTED);
  if (!read.ok) return read;
  if (!exit.ok) {
    return err(
      toolError(exit.error, {
        tool: 'ffmpeg',
        install: FFMPEG_INSTALL,
        exitCode: 'FACE_TRACK_FAILED',
        exitMessage: 'ffmpeg failed while reading frames for the face track.',
      }),
    );
  }
  return read;
}

async function readBoxes(
  stdout: NodeJS.ReadableStream,
  detectors: FaceDetectors,
  letterbox: Letterbox,
): Promise<Result<(FaceBox | undefined)[], EngineError>> {
  const chunker = createFrameChunker(FRAME_BYTES);
  const boxes: (FaceBox | undefined)[] = [];
  let wide = false;
  let previous: FaceBox | undefined;
  for await (const chunk of stdout) {
    const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
    for (const frame of chunker.push(bytes)) {
      const scan = { letterbox, index: boxes.length, wide, previous };
      const found = await detectFace(detectors, frame, scan);
      if (!found.ok) return found;
      boxes.push(found.value.box);
      wide ||= found.value.changed;
      previous = found.value.box ?? previous;
    }
  }
  return ok(boxes);
}
