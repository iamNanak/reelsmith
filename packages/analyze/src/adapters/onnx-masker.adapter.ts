import { join } from 'node:path';
import type { ProcessRunner, WorkFs } from '@reelsmith/platform';
import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import { brightenDim, isEmptyMask, personShare } from '../domain/dim-frame.js';
import { MASK_FILE } from '../domain/mask-commands.js';
import { expectedMaskFrames, maskGeometry, type MaskSize } from '../domain/mask-geometry.js';
import { SELFIE_SEGMENTATION_MODEL } from '../domain/model-catalog.js';
import { onnxMaskArgs, SELFIE_INPUT } from '../domain/onnx-mask-commands.js';
import { alphasToGray, rgbToPlanar } from '../domain/tensor-frames.js';
import type { ModelStore } from '../ports/model-store.port.js';
import type { Masker, MaskRequest } from '../ports/support.port.js';
import type { TensorModel, TensorModelLoader } from '../ports/tensor-model.port.js';
import { runMaskPipeline, type PipelineOutcome } from './mask-pipeline.js';
import { checkMaskRoom, ffmpegFailure, ownFailure, verifyMaskFile } from './mask-verify.js';
import { startModelStage, type ModelStage } from './model-stage.js';

export interface OnnxMaskerDeps {
  readonly runner: ProcessRunner;
  readonly ffmpeg: string;
  readonly ffprobe: string;
  /** Finds the verified selfie-segmentation model (MODEL_MISSING with a download hint). */
  readonly models: ModelStore;
  readonly loader: TensorModelLoader;
  readonly fs: Pick<WorkFs, 'ensureDir' | 'freeBytes' | 'remove'>;
}

type MaskStatus = 'none' | 'ready' | 'unavailable';

interface MaskJob {
  readonly deps: OnnxMaskerDeps;
  readonly req: MaskRequest;
  readonly size: MaskSize;
  readonly frameRate: FrameRate;
  readonly output: string;
}

/**
 * Person masks on any OS: ffmpeg → MediaPipe selfie segmentation (ONNX Runtime, in process)
 * → ffmpeg into `<outDir>/person-mask.mkv`, the same file the Apple Vision masker writes.
 * Every expected failure is a Result (analyze turns it into a warning); any failure removes
 * the partial file.
 */
export function createOnnxMasker(deps: OnnxMaskerDeps): Masker {
  return { mask: (req) => maskClip(deps, req) };
}

async function maskClip(
  deps: OnnxMaskerDeps,
  req: MaskRequest,
): Promise<Result<MaskStatus, EngineError>> {
  const { frameRate } = req.media;
  if (frameRate === undefined) {
    return err(engineError('FRAME_RATE_UNKNOWN', 'The clip has no frame grid to mask on.'));
  }
  const located = await deps.models.locate(SELFIE_SEGMENTATION_MODEL);
  if (!located.ok) return located;
  const size = maskGeometry(req.media);
  await deps.fs.ensureDir(req.outDir);
  const room = await checkMaskRoom({
    fs: deps.fs,
    outDir: req.outDir,
    size,
    durationMs: req.media.durationMs,
  });
  if (!room.ok) return room;
  const model = await deps.loader.load(located.value);
  if (!model.ok) return model;
  const output = join(req.outDir, MASK_FILE);
  const made = await writeMask({ deps, req, size, frameRate, output }, model.value).finally(() =>
    model.value.release(),
  );
  if (!made.ok) {
    await deps.fs.remove(output);
    return made;
  }
  return ok('ready');
}

async function writeMask(job: MaskJob, model: TensorModel): Promise<Result<void, EngineError>> {
  const { deps, req, size, frameRate, output } = job;
  const frames = expectedMaskFrames({ durationMs: req.media.durationMs, frameRate });
  const args = onnxMaskArgs({ input: req.input, output, frameRate, size, frames });
  let stage: ModelStage | undefined;
  const outcome = await runMaskPipeline({
    runner: deps.runner,
    decode: { file: deps.ffmpeg, args: args.decode },
    segment: ({ signal }) => {
      stage = startModelStage({
        name: 'onnx selfie segmentation',
        frameBytes: SELFIE_INPUT.width * SELFIE_INPUT.height * 3,
        process: (frame) => segmentFrame(model, frame),
        signal,
      });
      return stage.running;
    },
    encode: { file: deps.ffmpeg, args: args.encode },
    ...(req.signal ? { signal: req.signal } : {}),
  });
  const failure = pipelineFailure(outcome);
  if (failure !== undefined) return err(failure);
  const masked = stage?.frames() ?? 0;
  if (masked === 0) return err(engineError('MASK_FAILED', 'No video frames reached the model.'));
  return verifyMaskFile({
    runner: deps.runner,
    ffprobe: deps.ffprobe,
    output,
    size,
    expectedFrames: Math.min(masked, frames),
    ...(req.signal ? { signal: req.signal } : {}),
  });
}

/**
 * RGB24 frame at the model size → gray8 person mask at the model size. A dim frame where the
 * model sees no one gets a second look on a brightened copy (fade-ins from black; see
 * domain/dim-frame.ts); the second mask is kept only when it finds more person.
 */
async function segmentFrame(
  model: TensorModel,
  rgb: Uint8Array,
): Promise<Result<Uint8Array, EngineError>> {
  const first = await segmentOnce(model, rgb);
  if (!first.ok || !isEmptyMask(first.value)) return first;
  const brighter = brightenDim(rgb);
  if (brighter === undefined) return first;
  const second = await segmentOnce(model, brighter);
  if (!second.ok) return second;
  return personShare(second.value) > personShare(first.value) ? second : first;
}

async function segmentOnce(
  model: TensorModel,
  rgb: Uint8Array,
): Promise<Result<Uint8Array, EngineError>> {
  const dims = [1, 3, SELFIE_INPUT.height, SELFIE_INPUT.width];
  const out = await model.run({ pixel_values: { data: rgbToPlanar(rgb), dims } });
  if (!out.ok) return out;
  const alphas = out.value.alphas;
  if (alphas?.length !== SELFIE_INPUT.width * SELFIE_INPUT.height) {
    return err(
      engineError('MASK_FAILED', 'The segmentation model gave no mask of the expected size.'),
    );
  }
  return ok(alphasToGray(alphas));
}

/** The most telling failure: cancel, then the model, then decode, then encode. */
function pipelineFailure(outcome: PipelineOutcome): EngineError | undefined {
  if (outcome.cancelled) return engineError('ABORTED', 'Analysis was cancelled.');
  const modelError = ownFailure(outcome.segment);
  if (modelError !== undefined) {
    return engineError('MASK_FAILED', `Person segmentation failed: ${modelError.stderrTail}`);
  }
  const ffmpegError = ffmpegFailure(outcome);
  if (ffmpegError !== undefined) return ffmpegError;
  const anyFailed = !outcome.decode.ok || !outcome.segment.ok || !outcome.encode.ok;
  return anyFailed ? engineError('MASK_FAILED', 'The person-mask pipeline stopped.') : undefined;
}
