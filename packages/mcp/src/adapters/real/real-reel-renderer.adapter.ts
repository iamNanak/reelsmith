import {
  buildTimeline,
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type RenderReport,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import type { ProgressFn } from '../../ports/clip-analyzer.port.js';
import type { ReelRenderer, RenderRequest } from '../../ports/reel-renderer.port.js';

/** What encode's `openSourceFrames` may warn about; copied into the report's issues. */
interface SourceWarning {
  readonly code: string;
  readonly message: string;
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
    onWarning?: (warning: SourceWarning) => void;
    signal?: AbortSignal;
  }): Result<Source, EngineError>;
  openReelEncoder(req: {
    analysis: Analysis;
    timeline: Timeline;
    outPath: string;
    onProgress?: ProgressFn;
    signal?: AbortSignal;
  }): Promise<Result<Sink, EngineError>>;
  render(req: {
    plan: EditPlan;
    analysis: Analysis;
    source: Source;
    sink: Sink;
    onProgress?: ProgressFn;
    signal?: AbortSignal;
  }): Promise<Result<RenderReport, EngineError>>;
  /** Render's slot checks; run first so a bad style fails before the loudness pass. */
  validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
  /** analyze's `personMaskPath(analysis, workDir)`. */
  maskPath(analysis: Analysis): string | undefined;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
}

const ABORTED = engineError('ABORTED', 'Render was cancelled.');

/**
 * ReelRenderer on the real engine: plan → timeline → encode's source frames (with the person
 * mask) → render draws every frame into encode's reel encoder → verified MP4. On any failure
 * the sink is aborted and `<outPath>.part` removed; a cancel always comes back as ABORTED.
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
      return req.signal?.aborted === true ? err(ABORTED) : result;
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
  const timeline = buildTimeline(req.plan, req.analysis);
  const warnings: SourceWarning[] = [];
  const maskPath = engines.maskPath(req.analysis);
  const source = engines.openSourceFrames({
    analysis: req.analysis,
    timeline,
    ...(maskPath === undefined ? {} : { maskPath }),
    onWarning: (warning) => warnings.push(warning),
    ...optional(req),
  });
  if (!source.ok) {
    return source;
  }
  const sink = await engines.openReelEncoder({
    analysis: req.analysis,
    timeline,
    outPath: req.outPath,
    ...encoderOptions(req),
  });
  if (!sink.ok) {
    return sink;
  }
  const drawn = await drawInto(engines, { req, source: source.value, sink: sink.value });
  return drawn.ok ? ok(withWarnings(drawn.value, warnings)) : drawn;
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
  run: { req: RenderRequest; source: Source; sink: Sink },
): Promise<Result<RenderReport, EngineError>> {
  const { req, source, sink } = run;
  try {
    const result = await engines.render({
      plan: req.plan,
      analysis: req.analysis,
      source,
      sink,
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
