import {
  chooseFrameRate,
  engineError,
  err,
  frameRateToFps,
  ok,
  type Analysis,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import type { ProbeFacts } from './probe.js';
import { isVariableRate } from './variable-rate.js';

const MIN_CLIP_MS = 1000;
/** Longest clip a reel is edited from (plan_edit, story): a reel is short (0003). */
export const MAX_CLIP_MS = 180_000;
/** Longest source analyze takes; past MAX_CLIP_MS it is cut into clips (find_clips). */
export const MAX_SOURCE_MS = 3 * 3_600_000;

/** A source too long to edit as one reel: analysed in chunks, edited only as clips. */
export function isLongSource(durationMs: number): boolean {
  return durationMs > MAX_CLIP_MS;
}

type MediaInfo = Analysis['media'];

export interface MediaInput {
  readonly path: string;
  readonly facts: ProbeFacts;
  readonly file: { readonly sizeBytes: number; readonly sha256: string };
}

/** The analysis media block, with the one frame grid every later stage uses. */
export function buildMediaInfo({ path, facts, file }: MediaInput): Result<MediaInfo, EngineError> {
  const { durationMs } = facts;
  if (durationMs < MIN_CLIP_MS) {
    return err(
      engineError(
        'CLIP_TOO_SHORT',
        `The clip is ${String(durationMs)} ms; at least 1 s is needed.`,
      ),
    );
  }
  if (durationMs > MAX_SOURCE_MS) {
    return err(
      engineError(
        'CLIP_TOO_LONG',
        `The video is ${(durationMs / 3_600_000).toFixed(1)} h; the limit is 3 h.`,
        'Split the video into parts of 3 hours or less.',
      ),
    );
  }
  const frameRate = chooseFrameRate({ ...facts, durationMs });
  if (!frameRate.ok) {
    return frameRate;
  }
  return ok({
    path,
    sha256: file.sha256,
    sizeBytes: file.sizeBytes,
    durationMs,
    width: facts.width,
    height: facts.height,
    rotation: facts.rotation,
    fps: Math.round(frameRateToFps(frameRate.value) * 1000) / 1000,
    frameRate: frameRate.value,
    isVfr: isVariableRate({ ...facts, durationMs }),
    hasAudio: facts.hasAudio,
    colour: { transfer: facts.transfer },
  });
}

const MAX_STILLS = 6;
const MS_PER_STILL = 2000;

/** Evenly spread still times (centre of each slice), one per 2 s, at most six. */
export function pickStillTimes(durationMs: number): number[] {
  const count = Math.min(MAX_STILLS, Math.max(1, Math.floor(durationMs / MS_PER_STILL)));
  const slice = durationMs / count;
  return Array.from({ length: count }, (_, k) => Math.round(slice * (k + 0.5)));
}

export interface AnalysisIdInput {
  readonly sha256: string;
  readonly model: string;
  readonly pipelineVersion: number;
}

/**
 * Same clip + same model + same pipeline → same id, so re-analysing is a cache hit and plans
 * stay valid. Readable and safe as a folder name.
 */
export function analysisIdOf({ sha256, model, pipelineVersion }: AnalysisIdInput): string {
  const modelPart = model.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `an-${sha256.slice(0, 12)}-${modelPart}-v${String(pipelineVersion)}`;
}

/** The person mask video analyze writes when masks.person is 'ready' (FFV1 gray8 mkv). */
export function personMaskPath(
  analysis: Pick<Analysis, 'id' | 'masks'>,
  workDir: string,
): string | undefined {
  return analysis.masks.person === 'ready'
    ? `${workDir}/${analysis.id}/person-mask.mkv`
    : undefined;
}
