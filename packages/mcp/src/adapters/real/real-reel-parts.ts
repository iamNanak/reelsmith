import {
  engineError,
  err,
  ok,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import { DEFAULT_COLOUR_STRENGTH, type RenderLook } from '../../domain/render-look.js';
import type { ProgressFn } from '../../ports/clip-analyzer.port.js';
import type { RenderRequest } from '../../ports/reel-renderer.port.js';
import type { Music, ResolvedMusic, SourceWarning } from './real-reel-encoder.js';
import type { AbortableSink, ReelEngines } from './real-reel-engines.js';

/** Pieces the real reel renderer and the container share (moved out of the adapter, unchanged). */

export const ABORTED = engineError('ABORTED', 'Render was cancelled.');

/** The plan's track as a file; a track that is not installed stops the render before ffmpeg. */
export function resolveMusic(
  engines: Pick<ReelEngines<unknown, AbortableSink>, 'musicPath'>,
  music: Music | undefined,
): Result<ResolvedMusic | undefined, EngineError> {
  if (music === undefined) {
    return ok(undefined);
  }
  const path = engines.musicPath(music.trackId);
  if (!path.ok) {
    return path;
  }
  const { fit, gainDb, fadeOutMs, duckDb } = music;
  return ok({ path: path.value, fit, gainDb, fadeOutMs, duckDb });
}

/** encode's source frames for this canvas: person mask as alpha, colour grade applied. */
export function openSource<Source, Sink extends AbortableSink>(
  engines: Pick<ReelEngines<Source, Sink>, 'openSourceFrames' | 'maskPath' | 'faceTrackPath'>,
  open: {
    req: Pick<RenderRequest, 'plan' | 'analysis' | 'look' | 'signal' | 'onProgress'>;
    timeline: Timeline;
    shape: { canvas?: Canvas };
    onWarning: (warning: SourceWarning) => void;
  },
): Result<Source, EngineError> {
  const { req } = open;
  return engines.openSourceFrames({
    analysis: req.analysis,
    timeline: open.timeline,
    ...withOptional({
      maskPath: engines.maskPath(req.analysis),
      grade: req.plan.grade,
      faceTrackPath: engines.faceTrackPath(req.analysis),
      reframe: req.plan.reframe,
      autoColour: autoColourOf(req.look),
    }),
    ...open.shape,
    onWarning: open.onWarning,
    ...optional(req),
  });
}

/** Only the fields that have a value (exactOptionalPropertyTypes). */
export function withOptional<T extends Record<string, unknown>>(
  fields: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

function autoColourOf(look: RenderLook | undefined): { strength: number } | undefined {
  if (look?.autoColour !== 'on') return undefined;
  return { strength: look.colourStrength ?? DEFAULT_COLOUR_STRENGTH };
}

/** The look's render options: transitions, the pops picked on the kept words, and where they sit. */
export function lookOptions<Source, Sink extends AbortableSink>(
  engines: Pick<ReelEngines<Source, Sink>, 'emojiPops'>,
  look: RenderLook | undefined,
  timeline: Timeline,
) {
  const emojis =
    look?.emojis === 'auto' ? engines.emojiPops(timeline.words, look.emojiOverrides ?? []) : [];
  const byCaption = emojis.length > 0 && look?.emojiPlacement === 'caption';
  return withOptional({
    transitions: look?.transitions,
    emojis: emojis.length === 0 ? undefined : emojis,
    emojiPlacement: byCaption ? ('caption' as const) : undefined,
  });
}

const ASSET_HINT =
  'Reinstall Reelsmith, or rebuild the bundled looks and sounds with: pnpm --filter @reelsmith/encode assets:generate';

/** encode's asset errors point at its own script; give the agent the command to run. */
export function withAssetHint(error: EngineError): EngineError {
  const broken = ['LUT_MISSING', 'SFX_MISSING', 'ASSETS_UNREADABLE'].includes(error.code);
  return broken ? { ...error, hint: ASSET_HINT } : error;
}

/** Cheap checks before ffmpeg starts: the clip is there and the style accepts the plan. */
export async function preflight(
  engines: Pick<ReelEngines<unknown, AbortableSink>, 'exists' | 'validateStyleSlots'>,
  req: { plan: EditPlan; analysis: Analysis; signal?: AbortSignal },
): Promise<Result<void, EngineError>> {
  if (req.signal?.aborted === true) {
    return err(ABORTED);
  }
  const clip = req.analysis.media.path;
  if (!(await engines.exists(clip))) {
    return err(
      engineError(
        'CLIP_NOT_FOUND',
        `The clip ${clip} is gone.`,
        'Put the clip back where it was, or analyze it again from its new place.',
      ),
    );
  }
  const issues = await engines.validateStyleSlots(req.plan, req.analysis);
  const first = issues.find((issue) => issue.severity === 'error');
  return first === undefined ? ok(undefined) : err(issueError(first));
}

function issueError(issue: PlanIssue): EngineError {
  const where = issue.path === '' ? '' : ` at ${issue.path}`;
  return engineError(issue.code, `${issue.message}${where}`, issue.hint);
}

export function optional(req: { onProgress?: ProgressFn; signal?: AbortSignal }): {
  onProgress?: ProgressFn;
  signal?: AbortSignal;
} {
  return {
    ...(req.onProgress === undefined ? {} : { onProgress: req.onProgress }),
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  };
}
