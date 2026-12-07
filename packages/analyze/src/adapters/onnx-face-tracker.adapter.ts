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
import { bestFace, FACE_INPUT_SIDE } from '../domain/blazeface.js';
import {
  buildFaceTrack,
  FACE_TRACK_FILE,
  faceDecodeArgs,
  letterboxFor,
  toFrameBox,
  type Letterbox,
} from '../domain/face-track.js';
import { createFrameChunker } from '../domain/frame-chunker.js';
import { FACE_DETECTION_MODEL } from '../domain/model-catalog.js';
import { rgbToSigned } from '../domain/tensor-frames.js';
import type { FaceTracker, FaceTrackRequest } from '../ports/face.port.js';
import type { ModelStore } from '../ports/model-store.port.js';
import type { TensorModel, TensorModelLoader } from '../ports/tensor-model.port.js';
import { FFMPEG_INSTALL, toolError } from './tool-error.js';

export interface OnnxFaceTrackerDeps {
  readonly runner: ProcessRunner;
  readonly ffmpeg: string;
  /** Finds the verified BlazeFace model (MODEL_MISSING with a download hint). */
  readonly models: ModelStore;
  readonly loader: TensorModelLoader;
  readonly fs: Pick<WorkFs, 'ensureDir' | 'writeFileAtomic'>;
}

type FaceStatus = 'none' | 'ready' | 'unavailable';
const FRAME_BYTES = FACE_INPUT_SIDE * FACE_INPUT_SIDE * 3;
const ABORTED = engineError('ABORTED', 'Analysis was cancelled.');

/**
 * The main face, ten times a second, with MediaPipe BlazeFace (short range) through ONNX
 * Runtime: ffmpeg decodes letterboxed 128x128 frames, the model runs in process, and the boxes
 * (fractions of the upright frame) go to `<outDir>/face-track.json`.
 */
export function createOnnxFaceTracker(deps: OnnxFaceTrackerDeps): FaceTracker {
  return { track: (req) => trackClip(deps, req) };
}

async function trackClip(
  deps: OnnxFaceTrackerDeps,
  req: FaceTrackRequest,
): Promise<Result<FaceStatus, EngineError>> {
  const located = await deps.models.locate(FACE_DETECTION_MODEL);
  if (!located.ok) return located;
  const model = await deps.loader.load(located.value);
  if (!model.ok) return model;
  const boxes = await detectAll(deps, req, model.value).finally(() => model.value.release());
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
  model: TensorModel,
): Promise<Result<(FaceBox | undefined)[], EngineError>> {
  const display = { width: req.media.width, height: req.media.height };
  const args = faceDecodeArgs({ input: req.input, display, durationMs: req.media.durationMs });
  const stop = new AbortController();
  const relay = () => {
    stop.abort();
  };
  req.signal?.addEventListener('abort', relay, { once: true });
  const decoder = deps.runner.spawn({ file: deps.ffmpeg, args }, { signal: stop.signal });
  const read = await readBoxes(decoder.stdout, model, letterboxFor(display)).catch(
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
  model: TensorModel,
  letterbox: Letterbox,
): Promise<Result<(FaceBox | undefined)[], EngineError>> {
  const chunker = createFrameChunker(FRAME_BYTES);
  const boxes: (FaceBox | undefined)[] = [];
  for await (const chunk of stdout) {
    const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
    for (const frame of chunker.push(bytes)) {
      const box = await detect(model, frame, letterbox);
      if (!box.ok) return box;
      boxes.push(box.value);
    }
  }
  return ok(boxes);
}

async function detect(
  model: TensorModel,
  rgb: Uint8Array,
  letterbox: Letterbox,
): Promise<Result<FaceBox | undefined, EngineError>> {
  const dims = [1, FACE_INPUT_SIDE, FACE_INPUT_SIDE, 3];
  const out = await model.run({ input: { data: rgbToSigned(rgb), dims } });
  if (!out.ok) return err(engineError('FACE_TRACK_FAILED', out.error.message));
  const { regressors, classificators: scores } = out.value;
  if (regressors === undefined || scores === undefined) {
    return err(engineError('FACE_TRACK_FAILED', 'The face model gave no boxes or scores.'));
  }
  const box = bestFace({ regressors, scores });
  return ok(box === undefined ? undefined : toFrameBox(box, letterbox));
}
