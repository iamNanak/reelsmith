import {
  err,
  hasErrors,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type RenderReport,
  type Result,
} from '@reelsmith/schema';
import { captionEvents } from '../domain/caption-frame.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import { cueEvents } from '../domain/cue-schedule.js';
import { frameStartMs } from '../domain/frame-clock.js';
import { CANVAS_9X16, type Size } from '../domain/geometry.js';
import type { BundledFont, FontProvider } from '../ports/font-provider.port.js';
import type { FrameSink, FrameSource } from '../ports/frame.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { StyleSource } from '../ports/style-source.port.js';
import type { Surface } from '../ports/surface.port.js';
import { createPasses, type FramePasses } from './frame-passes.js';
import { issuesToError, prepareRender, type PreparedRender } from './prepare-render.js';
import { layoutCaptions, loadCues } from './render-setup.js';
import { ABORTED, carriedError, renderTimeline, type ProgressFn } from './render-timeline.js';
import type { ValidateStyleSlots } from './validate-style-slots.js';

export interface RenderDeps {
  readonly styles: StyleSource;
  readonly validateStyleSlots: ValidateStyleSlots;
  readonly fonts: FontProvider;
  readonly createPainter: (fonts: readonly BundledFont[]) => Promise<LayerPainter>;
  readonly createSurface: (size: Size) => Surface;
  readonly look: CaptionLook;
  readonly now: () => number;
}

export interface RenderRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly source: FrameSource;
  readonly sink: FrameSink;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

export type RenderFn = (req: RenderRequest) => Promise<Result<RenderReport, EngineError>>;

interface Drawn {
  readonly frames: number;
  readonly passes: FramePasses;
  readonly issues: readonly PlanIssue[];
}

async function prepare(deps: RenderDeps, req: RenderRequest) {
  const issues = await deps.validateStyleSlots(req.plan, req.analysis);
  if (hasErrors(issues)) {
    return err(issuesToError(issues.filter((issue) => issue.severity === 'error')) ?? ABORTED);
  }
  const style = await deps.styles.readStyle(req.plan.style.id);
  if (!style.ok) return style;
  return prepareRender(req.plan, req.analysis, style.value);
}

async function draw(
  deps: RenderDeps,
  req: RenderRequest,
  prepared: PreparedRender,
): Promise<Result<Drawn, EngineError>> {
  const bundled = await deps.fonts.bundled();
  if (!bundled.ok) return bundled;
  const files = { bundled: bundled.value, style: await deps.fonts.styleFonts(req.plan.style.id) };
  const painter = await deps.createPainter(bundled.value);
  try {
    const cues = loadCues(painter, prepared, files);
    if (!cues.ok) return cues;
    const captions = layoutCaptions(painter, prepared, deps.look);
    const surface = deps.createSurface(CANVAS_9X16);
    const passes = createPasses({
      surface,
      painter,
      rate: req.source.frameRate,
      cues: cues.value,
      captions: { pages: prepared.captionPages, layouts: captions.layouts },
      look: deps.look,
      maskReady: prepared.maskReady,
    });
    const run = { ...req, surface, passes, frameCount: req.source.frameCount, now: deps.now };
    const frames = await renderTimeline(run);
    return frames.ok ? ok({ frames: frames.value, passes, issues: captions.issues }) : frames;
  } finally {
    painter.dispose();
  }
}

function maskMissIssue(misses: number): PlanIssue[] {
  if (misses === 0) return [];
  return [
    {
      severity: 'warning',
      code: 'MASK_UNAVAILABLE',
      path: '',
      message: `${String(misses)} frames had no person mask, so the cue covers the speaker there.`,
    },
  ];
}

function buildReport(
  req: RenderRequest,
  context: { prepared: PreparedRender; drawn: Drawn; outputPath: string; renderMs: number },
): RenderReport {
  const { prepared, drawn } = context;
  const rate = req.source.frameRate;
  return {
    version: 1,
    outputPath: context.outputPath,
    durationMs: Math.round(frameStartMs(rate, drawn.frames)),
    frameRate: rate,
    frames: drawn.frames,
    captionEvents: captionEvents(prepared.captionUnits, rate),
    cueEvents: cueEvents(prepared.cues.map((cue) => cue.schedule)),
    stageMs: { render: context.renderMs },
    issues: [...prepared.issues, ...drawn.issues, ...maskMissIssue(drawn.passes.maskMisses)],
  };
}

async function run(
  deps: RenderDeps,
  req: RenderRequest,
): Promise<Result<RenderReport, EngineError>> {
  const startedAt = deps.now();
  if (req.signal?.aborted === true) return err(ABORTED);
  const prepared = await prepare(deps, req);
  if (!prepared.ok) return prepared;
  const drawn = await draw(deps, req, prepared.value);
  if (!drawn.ok) return drawn;
  const renderMs = Math.max(0, deps.now() - startedAt);
  const closed = await req.sink.close();
  if (!closed.ok) return closed;
  const context = { prepared: prepared.value, drawn: drawn.value, renderMs };
  return ok(buildReport(req, { ...context, outputPath: closed.value.outputPath }));
}

/**
 * render(): check the plan against the style, prepare everything, draw every frame into the
 * sink, then close it. On any failure before close it aborts the sink (never closes it) and
 * returns the error; a thrown bug aborts the sink too, then rethrows.
 */
export function createRenderJob(deps: RenderDeps): RenderFn {
  return async (req) => {
    // Once close() has started the sink is finished either way; aborting it then is wrong.
    const state = { closing: false };
    const sink: FrameSink = {
      write: (frame) => req.sink.write(frame),
      abort: () => req.sink.abort(),
      close: () => {
        state.closing = true;
        return req.sink.close();
      },
    };
    try {
      const result = await run(deps, { ...req, sink });
      if (!result.ok && !state.closing) await req.sink.abort();
      return result;
    } catch (cause) {
      if (!state.closing) await req.sink.abort();
      const carried = carriedError(cause);
      if (carried === undefined) throw cause;
      return err(carried);
    }
  };
}
