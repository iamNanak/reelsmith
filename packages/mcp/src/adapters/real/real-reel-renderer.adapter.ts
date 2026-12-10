import {
  buildTimeline,
  engineError,
  err,
  ok,
  type Analysis,
  type Canvas,
  type EditPlan,
  type Grade,
  type EngineError,
  type PlanIssue,
  type RenderReport,
  type Result,
  type Sfx,
  type Timeline,
} from '@reelsmith/schema';
import { DEFAULT_COLOUR_STRENGTH, type RenderLook } from '../../domain/render-look.js';
import type { ProgressFn } from '../../ports/clip-analyzer.port.js';
import type { ReelRenderer, RenderRequest } from '../../ports/reel-renderer.port.js';

/** What encode's source frames and audio mix warn about; copied into the report's issues. */
interface SourceWarning {
  readonly code: string;
  readonly message: string;
}

type Music = NonNullable<EditPlan['audio']['music']>;

/** The plan's music resolved to a processed file, in encode's ReelMusic shape. */
interface ResolvedMusic {
  readonly path: string;
  readonly fit: Music['fit'];
  readonly gainDb: number;
  readonly fadeOutMs: number;
  readonly duckDb: number;
}

/** One emoji pop, in viz's and render's shape. */
interface EmojiPop {
  readonly word: number;
  readonly atMs: number;
  readonly emoji: string;
}

/** The minimum mcp needs from a frame sink: abort it on any failure. */
interface AbortableSink {
  abort(): Promise<void>;
}

/**
 * The engine calls this adapter joins, typed by shape so the container passes encode's and
 * render's own functions (tsc fails there if their frame ports drift apart).
 */
export interface ReelEngines<Source, Sink extends AbortableSink> {
  openSourceFrames(req: {
    analysis: Analysis;
    timeline: Timeline;
    maskPath?: string;
    canvas?: Canvas;
    grade?: Grade;
    /** Auto-reframe: the crop follows the face for footage and mask alike. */
    faceTrackPath?: string;
    /** The plan's `reframe`; `center` keeps the centre crop. Absent → `face`. */
    reframe?: NonNullable<EditPlan['reframe']>;
    /** Auto colour correction from the clip's key frames, before the grade. */
    autoColour?: { strength: number };
    onWarning?: (warning: SourceWarning) => void;
    signal?: AbortSignal;
  }): Result<Source, EngineError>;
  openReelEncoder(req: {
    analysis: Analysis;
    timeline: Timeline;
    outPath: string;
    canvas?: Canvas;
    music?: ResolvedMusic;
    sfx?: readonly Sfx[];
    onWarning?: (warning: SourceWarning) => void;
    onProgress?: ProgressFn;
    signal?: AbortSignal;
  }): Promise<Result<Sink, EngineError>>;
  /** The installed music file: MUSIC_TRACK_NOT_FOUND or ASSET_NOT_INSTALLED (with the fetch command). */
  musicPath(trackId: string): Result<string, EngineError>;
  render(req: {
    plan: EditPlan;
    analysis: Analysis;
    source: Source;
    sink: Sink;
    canvas?: Canvas;
    faceTrackPath?: string;
    transitions?: NonNullable<RenderLook['transitions']>;
    emojis?: readonly EmojiPop[];
    onProgress?: ProgressFn;
    signal?: AbortSignal;
  }): Promise<Result<RenderReport, EngineError>>;
  /** viz's pickEmojiPops on the kept words, with the agent's overrides. */
  emojiPops(
    words: Timeline['words'],
    overrides: NonNullable<RenderLook['emojiOverrides']>,
  ): EmojiPop[];
  /** Render's slot checks; run first so a bad style fails before the loudness pass. */
  validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
  /** analyze's `personMaskPath(analysis, workDir)`. */
  maskPath(analysis: Analysis): string | undefined;
  /** `<workDir>/<analysisId>/face-track.json` when the analysis has a face track. */
  faceTrackPath(analysis: Analysis): string | undefined;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
}

const ABORTED = engineError('ABORTED', 'Render was cancelled.');

/**
 * ReelRenderer on the real engine: plan → timeline → encode's source frames (person mask,
 * colour grade, canvas size) → render draws every frame (captions, cues, camera moves aimed by
 * the face track, data visuals) into encode's reel encoder (cut audio plus sound effects) →
 * verified MP4. Encode's warnings (MASK_*, SFX_*, REFRAME_*) join the report's issues. On any failure the
 * sink is aborted and `<outPath>.part` removed; a cancel always comes back as ABORTED.
 */
export function createRealReelRenderer<Source, Sink extends AbortableSink>(
  engines: ReelEngines<Source, Sink>,
): ReelRenderer {
  return {
    render: async (req) => {
      const result = await renderReel(engines, req);
      if (result.ok) {
        return result;
      }
      await engines.remove(`${req.outPath}.part`);
      return req.signal?.aborted === true ? err(ABORTED) : err(withAssetHint(result.error));
    },
  };
}

async function renderReel<Source, Sink extends AbortableSink>(
  engines: ReelEngines<Source, Sink>,
  req: RenderRequest,
): Promise<Result<RenderReport, EngineError>> {
  const checked = await preflight(engines, req);
  if (!checked.ok) {
    return checked;
  }
  const music = resolveMusic(engines, req.plan.audio.music);
  if (!music.ok) {
    return music;
  }
  const timeline = buildTimeline(req.plan, req.analysis);
  const warnings: SourceWarning[] = [];
  const onWarning = (warning: SourceWarning): void => {
    warnings.push(warning);
  };
  const shape = withOptional({ canvas: req.canvas ?? req.plan.canvases[0] });
  const source = openSource(engines, { req, timeline, shape, onWarning });
  if (!source.ok) {
    return source;
  }
  const sink = await engines.openReelEncoder({
    analysis: req.analysis,
    timeline,
    outPath: req.outPath,
    ...shape,
    ...withOptional({ sfx: req.plan.audio.sfx, music: music.value }),
    onWarning,
    ...encoderOptions(req),
  });
  if (!sink.ok) {
    return sink;
  }
  const look = lookOptions(engines, req.look, timeline);
  const run = { req: { ...req, ...shape }, source: source.value, sink: sink.value, look };
  const drawn = await drawInto(engines, run);
  return drawn.ok ? ok(withWarnings(drawn.value, warnings)) : drawn;
}

/** The plan's track as a file; a track that is not installed stops the render before ffmpeg. */
function resolveMusic(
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
function openSource<Source, Sink extends AbortableSink>(
  engines: ReelEngines<Source, Sink>,
  open: {
    req: RenderRequest;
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
function withOptional<T extends Record<string, unknown>>(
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

/** The look's render options: transitions, and the pops picked on the kept words. */
function lookOptions<Source, Sink extends AbortableSink>(
  engines: Pick<ReelEngines<Source, Sink>, 'emojiPops'>,
  look: RenderLook | undefined,
  timeline: Timeline,
) {
  const emojis =
    look?.emojis === 'auto' ? engines.emojiPops(timeline.words, look.emojiOverrides ?? []) : [];
  return withOptional({
    transitions: look?.transitions,
    emojis: emojis.length === 0 ? undefined : emojis,
  });
}

const ASSET_HINT =
  'Reinstall Reelsmith, or rebuild the bundled looks and sounds with: pnpm --filter @reelsmith/encode assets:generate';

/** encode's asset errors point at its own script; give the agent the command to run. */
function withAssetHint(error: EngineError): EngineError {
  const broken = ['LUT_MISSING', 'SFX_MISSING', 'ASSETS_UNREADABLE'].includes(error.code);
  return broken ? { ...error, hint: ASSET_HINT } : error;
}

/** Cheap checks before ffmpeg starts: the clip is there and the style accepts the plan. */
async function preflight(
  engines: Pick<ReelEngines<unknown, AbortableSink>, 'exists' | 'validateStyleSlots'>,
  req: RenderRequest,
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

/** render aborts the sink itself on failure; this also covers a thrown bug. */
async function drawInto<Source, Sink extends AbortableSink>(
  engines: ReelEngines<Source, Sink>,
  run: { req: RenderRequest; source: Source; sink: Sink; look: ReturnType<typeof lookOptions> },
): Promise<Result<RenderReport, EngineError>> {
  const { req, source, sink } = run;
  try {
    const result = await engines.render({
      plan: req.plan,
      analysis: req.analysis,
      source,
      sink,
      ...withOptional({ canvas: req.canvas, faceTrackPath: engines.faceTrackPath(req.analysis) }),
      ...run.look,
      ...optional(req),
    });
    if (!result.ok) {
      await sink.abort();
    }
    return result;
  } catch (error) {
    await sink.abort();
    throw error;
  }
}

/**
 * render reports 'render' progress for every frame it draws; the encoder's own per-frame
 * 'encode' progress would make the percentage jump back and forth, so only its other stages
 * (the loudness pass, done) are passed on.
 */
function encoderOptions(req: RenderRequest): { onProgress?: ProgressFn; signal?: AbortSignal } {
  const { onProgress } = req;
  return {
    ...(onProgress === undefined
      ? {}
      : {
          onProgress: (p: Parameters<ProgressFn>[0]) => {
            if (p.stage !== 'encode') onProgress(p);
          },
        }),
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  };
}

function optional(req: RenderRequest): { onProgress?: ProgressFn; signal?: AbortSignal } {
  return {
    ...(req.onProgress === undefined ? {} : { onProgress: req.onProgress }),
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  };
}

function withWarnings(report: RenderReport, warnings: readonly SourceWarning[]): RenderReport {
  const issues: PlanIssue[] = warnings.map((warning) => ({
    severity: 'warning',
    code: warning.code,
    path: '',
    message: warning.message,
  }));
  return { ...report, issues: [...report.issues, ...issues] };
}
