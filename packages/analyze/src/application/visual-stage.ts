import {
  engineError,
  err,
  ok,
  type Analysis,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { pickStillTimes } from '../domain/media-info.js';
import type { AnalyzeDeps } from './analyze-deps.js';
import { withSignal } from './speech-stage.js';

type ProgressFn = (p: { stage: string; percent: number; note?: string }) => void;

export interface VisualInput {
  readonly deps: AnalyzeDeps;
  readonly path: string;
  readonly media: Analysis['media'];
  /** The analysis folder; masks and the face track are written here. */
  readonly dir: string;
  readonly onProgress?: ProgressFn;
  readonly onWarning?: (warning: EngineError) => void;
  readonly signal?: AbortSignal;
}

export interface Visuals {
  readonly stills: Analysis['stills'];
  readonly person: Analysis['masks']['person'];
  /** Undefined when no face tracker is wired (the field stays out of the analysis). */
  readonly faces: Analysis['faces'];
}

type Status = 'none' | 'ready' | 'unavailable';

/** Stills, then person masks, then the face track (when a tracker is wired). */
export async function visualStage(input: VisualInput): Promise<Result<Visuals, EngineError>> {
  const { deps, signal } = input;
  if (signal?.aborted === true) return err(engineError('ABORTED', 'Analysis was cancelled.'));
  input.onProgress?.({ stage: 'stills', percent: 70 });
  const stills = await deps.stills.extract({
    input: input.path,
    atMs: pickStillTimes(input.media.durationMs),
    outDir: `${input.dir}/stills`,
    ...withSignal(signal),
  });
  if (!stills.ok) return stills;
  const person = await personMaskStage(input);
  if (!person.ok) return person;
  const tracker = deps.faces;
  if (tracker === undefined)
    return ok({ stills: stills.value, person: person.value, faces: undefined });
  input.onProgress?.({ stage: 'faces', percent: 90 });
  const faces = await softly(input, {
    label: 'Face track',
    stage: 'faces',
    run: (req) => tracker.track(req),
  });
  return faces.ok ? ok({ stills: stills.value, person: person.value, faces: faces.value }) : faces;
}

/**
 * A long source gets stills only: masks and the face track are made for each clip when it is
 * cut out (clip_to_plan), not for hours of footage no reel will show.
 */
export async function longVisualStage(input: VisualInput): Promise<Result<Visuals, EngineError>> {
  const { deps, signal } = input;
  if (signal?.aborted === true) return err(engineError('ABORTED', 'Analysis was cancelled.'));
  input.onProgress?.({ stage: 'stills', percent: 70 });
  const stills = await deps.stills.extract({
    input: input.path,
    atMs: pickStillTimes(input.media.durationMs),
    outDir: `${input.dir}/stills`,
    ...withSignal(signal),
  });
  if (!stills.ok) return stills;
  input.onProgress?.({
    stage: 'masks',
    percent: 90,
    note: 'Long source: person masks and the face track are made per clip by clip_to_plan.',
  });
  return ok({ stills: stills.value, person: 'unavailable', faces: undefined });
}

/**
 * The person-mask step alone (also re-run on a cache hit whose mask file was deleted).
 * A failure becomes 'unavailable' plus a warning; only a cancel stops the analysis.
 */
export function personMaskStage(input: VisualInput): Promise<Result<Status, EngineError>> {
  input.onProgress?.({ stage: 'masks', percent: 80 });
  return softly(input, {
    label: 'Person masks',
    stage: 'masks',
    run: (req) => input.deps.masker.mask(req),
  });
}

type StepRequest = Parameters<AnalyzeDeps['masker']['mask']>[0];

interface SoftStep {
  readonly label: string;
  readonly stage: 'masks' | 'faces';
  readonly run: (req: StepRequest) => Promise<Result<Status, EngineError>>;
}

/** A failure becomes 'unavailable' plus a warning; only a cancel stops the analysis. */
async function softly(input: VisualInput, step: SoftStep): Promise<Result<Status, EngineError>> {
  const result = await step.run({
    input: input.path,
    outDir: input.dir,
    media: input.media,
    ...withSignal(input.signal),
  });
  if (result.ok || result.error.code === 'ABORTED') return result;
  input.onWarning?.(result.error);
  input.onProgress?.({
    stage: step.stage,
    percent: step.stage === 'masks' ? 90 : 95,
    note: `${step.label} unavailable (${result.error.code}): ${result.error.message}`,
  });
  return ok('unavailable');
}
