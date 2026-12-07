import {
  engineError,
  err,
  ok,
  type EngineError,
  type FaceBox,
  type Result,
} from '@reelsmith/schema';
import { longRangeFaces, LONG_INPUT_SIDE, type ScoredBox } from '../domain/blazeface-long.js';
import { bestFace, FACE_INPUT_SIDE } from '../domain/blazeface.js';
import { chooseFace, needsLongRange, type ScoredFace } from '../domain/face-choice.js';
import { splitFaceFrame, toFrameBox, type Letterbox } from '../domain/face-track.js';
import { FACE_DETECTION_MODEL, FACE_LONG_RANGE_MODEL } from '../domain/model-catalog.js';
import { rgbToPlanarBytes, rgbToSigned } from '../domain/tensor-frames.js';
import type { ModelStore } from '../ports/model-store.port.js';
import type { TensorModel, TensorModelLoader } from '../ports/tensor-model.port.js';

/** The short-range BlazeFace, and the long-range one when it is downloaded. */
export interface FaceDetectors {
  readonly short: TensorModel;
  readonly long: TensorModel | undefined;
}

/**
 * Loads both face models. Short range is required (MODEL_MISSING with a download hint); long
 * range is optional, so a missing or unloadable long-range file only means no wide-shot help.
 */
export async function loadFaceDetectors(
  models: ModelStore,
  loader: TensorModelLoader,
): Promise<Result<FaceDetectors, EngineError>> {
  const shortPath = await models.locate(FACE_DETECTION_MODEL);
  if (!shortPath.ok) return shortPath;
  const short = await loader.load(shortPath.value);
  if (!short.ok) return short;
  const longPath = await models.locate(FACE_LONG_RANGE_MODEL);
  const long = longPath.ok ? await loader.load(longPath.value) : undefined;
  return ok({ short: short.value, long: long?.ok === true ? long.value : undefined });
}

export async function releaseFaceDetectors(detectors: FaceDetectors): Promise<void> {
  await detectors.short.release();
  await detectors.long?.release();
}

/** Where a sample sits in the clip scan, for deciding whether long range runs on it. */
export interface FaceScan {
  readonly letterbox: Letterbox;
  readonly index: number;
  readonly wide: boolean;
  /** The last face chosen in the clip, so long-range fills stay on the same person. */
  readonly previous: FaceBox | undefined;
}

export interface FaceFound {
  readonly box: FaceBox | undefined;
  /** Long range changed the short-range answer on this sample. */
  readonly changed: boolean;
}

/**
 * The face in one stacked RGB24 sample (`faceDecodeArgs`), as a fraction of the upright frame:
 * short range on its 128 square, long range on the full square when `needsLongRange` says so, then
 * `chooseFace`.
 */
export async function detectFace(
  detectors: FaceDetectors,
  rgb: Uint8Array,
  scan: FaceScan,
): Promise<Result<FaceFound, EngineError>> {
  const squares = splitFaceFrame(rgb);
  const short = await detectShort(detectors.short, squares.short);
  if (!short.ok) return short;
  const shortBox = mapped(short.value, scan.letterbox);
  const need = { index: scan.index, shortFound: short.value !== undefined, wide: scan.wide };
  if (detectors.long === undefined || !needsLongRange(need)) {
    return ok({ box: shortBox, changed: false });
  }
  const long = await detectLong(detectors.long, squares.long);
  if (!long.ok) return long;
  const longFaces: ScoredFace[] = [];
  for (const face of long.value) {
    const box = toFrameBox(face.box, scan.letterbox);
    if (box !== undefined) longFaces.push({ score: face.score, box });
  }
  const box = chooseFace(shortBox, longFaces, scan.previous);
  return ok({ box, changed: box !== shortBox });
}

function mapped(box: FaceBox | undefined, letterbox: Letterbox): FaceBox | undefined {
  return box === undefined ? undefined : toFrameBox(box, letterbox);
}

async function detectShort(
  model: TensorModel,
  rgb: Uint8Array,
): Promise<Result<FaceBox | undefined, EngineError>> {
  const dims = [1, FACE_INPUT_SIDE, FACE_INPUT_SIDE, 3];
  const out = await model.run({ input: { data: rgbToSigned(rgb), dims } });
  if (!out.ok) return err(engineError('FACE_TRACK_FAILED', out.error.message));
  const { regressors, classificators: scores } = out.value;
  if (regressors === undefined || scores === undefined) {
    return err(engineError('FACE_TRACK_FAILED', 'The face model gave no boxes or scores.'));
  }
  return ok(bestFace({ regressors, scores }));
}

async function detectLong(
  model: TensorModel,
  rgb: Uint8Array,
): Promise<Result<ScoredBox[], EngineError>> {
  const dims = [1, 3, LONG_INPUT_SIDE, LONG_INPUT_SIDE];
  const out = await model.run({ input: { data: rgbToPlanarBytes(rgb), dims } });
  if (!out.ok) return err(engineError('FACE_TRACK_FAILED', out.error.message));
  const { scores, boxes } = out.value;
  if (scores === undefined || boxes === undefined) {
    return err(engineError('FACE_TRACK_FAILED', 'The long-range face model gave no boxes.'));
  }
  return ok(longRangeFaces({ scores, boxes }));
}
