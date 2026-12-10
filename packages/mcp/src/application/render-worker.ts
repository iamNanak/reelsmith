import {
  engineError,
  err,
  ok,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import type { JobResult, ReelOutput } from '../domain/job.js';
import { clipNamePath, plainReelPath, reelFileNames, sharePathFor } from '../domain/naming.js';
import type { ProgressFn } from '../ports/clip-analyzer.port.js';
import type { ReelRenderer } from '../ports/reel-renderer.port.js';
import type { ShareCopier } from '../ports/share-copier.port.js';
import type { FileInspector, WorkStore } from '../ports/work-store.port.js';
import { makeCover, type CoverDeps } from './clip-cover.js';
import type { JobWorker } from './job-queue.js';
import { loadPlanAndAnalysis } from './render-reel.js';

export interface RenderWorkerDeps {
  readonly renderer: ReelRenderer;
  readonly files: FileInspector;
  readonly work: WorkStore;
  /** Makes the under-28 MB copy of each canvas; without one, no share copies are made. */
  readonly shareCopier?: ShareCopier;
  /** Covers for clip plans (clip_to_plan); without them, no covers are made. */
  readonly covers?: CoverDeps;
}

/**
 * Renders a plan once per canvas, in plan order, into one file each: "take1.mp4" for 9:16
 * (exactly as in Phase 1) and "take1 16x9.mp4" and so on for the others. The paths are picked
 * together before the job starts, so a re-render never overwrites any of them.
 */
export function createRenderWorker(deps: RenderWorkerDeps): JobWorker {
  return {
    prepare: async (job) => {
      const planId = job.input.planId ?? '';
      const plan = await deps.work.loadPlan(planId);
      if (!plan.ok) return plan;
      const namePath = await namePathFor(deps, plan.value, planId);
      return ok(await outputPaths(deps.work, plan.value, namePath));
    },
    run: async (job, { signal, onProgress }) => {
      const loaded = await loadPlanAndAnalysis(deps, job.input.planId ?? '');
      if (!loaded.ok) {
        return loaded;
      }
      const paths = job.outputPaths ?? (job.outputPath === undefined ? [] : [job.outputPath]);
      const { plan, stored } = loaded.value;
      if (paths.length !== plan.canvases.length) {
        return err(engineError('INTERNAL', `Render job ${job.id} has no output path per canvas.`));
      }
      const namePath = await namePathFor(deps, plan, job.input.planId ?? '');
      const run = { plan, analysis: stored.analysis, paths, signal, onProgress, namePath };
      const rendered = await renderCanvases(deps, run);
      if (!rendered.ok || deps.covers === undefined) return rendered;
      return withCover(
        { ...deps, ...deps.covers },
        { ...run, planId: job.input.planId ?? '' },
        rendered.value,
      );
    },
    cleanup: async (job) => {
      const paths = job.outputPaths ?? (job.outputPath === undefined ? [] : [job.outputPath]);
      for (const path of paths) {
        await deps.work.removeFile(`${path}.part`);
        await deps.work.removeFile(`${sharePathFor(path)}.part`);
      }
    },
  };
}

/** Reels of a clip plan are named after the clip ("talk c12-87.mp4"), others after the source. */
async function namePathFor(
  deps: RenderWorkerDeps,
  plan: EditPlan,
  planId: string,
): Promise<string> {
  const info = await deps.covers?.clips.loadPlanInfo({
    analysisId: plan.source.analysisId,
    planId,
  });
  return info === undefined ? plan.source.path : clipNamePath(plan.source.path, info.clipId);
}

async function outputPaths(work: WorkStore, plan: EditPlan, namePath: string): Promise<string[]> {
  const names = reelFileNames(namePath, plan.canvases);
  const [only] = names;
  // One canvas: the Phase 1 naming ("take1 (2).mp4"), unchanged.
  return names.length === 1 && only !== undefined
    ? [await work.freeReelPath(only)]
    : work.freeReelPaths(names);
}

interface CanvasRun {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly paths: readonly string[];
  readonly signal: AbortSignal;
  readonly onProgress: ProgressFn;
  /** The path reel names come from (the source, or the clip's name for a clip plan). */
  readonly namePath: string;
}

/** How much of each canvas's progress bar the render takes when a share copy may follow. */
const RENDER_SHARE = 95;

async function renderCanvases(
  deps: Pick<RenderWorkerDeps, 'renderer' | 'shareCopier' | 'files'>,
  run: CanvasRun,
): Promise<Result<JobResult, EngineError>> {
  const outputs: ReelOutput[] = [];
  const names = reelFileNames(run.namePath, run.plan.canvases);
  for (const [index, canvas] of run.plan.canvases.entries()) {
    const output = await renderCanvas(deps, run, { index, canvas });
    if (!output.ok) {
      return output;
    }
    outputs.push(await withPreviousPath(deps.files, output.value, names[index]));
  }
  const [first] = outputs;
  if (first === undefined) {
    return err(engineError('INTERNAL', 'The plan has no canvases.'));
  }
  const share =
    first.shareOutputPath === undefined ? {} : { shareOutputPath: first.shareOutputPath };
  return ok({ outputPath: first.outputPath, report: first.report, outputs, ...share });
}

/** Names the earlier render a numbered file sits beside, when that file is still there. */
async function withPreviousPath(
  files: FileInspector,
  output: ReelOutput,
  fileName: string | undefined,
): Promise<ReelOutput> {
  const previous = fileName === undefined ? undefined : plainReelPath(output.outputPath, fileName);
  if (previous === undefined || !(await files.inspect(previous)).ok) return output;
  return { ...output, previousPath: previous };
}

/** One canvas: the reel, then (when a copier is wired) its share copy or a warning why not. */
async function renderCanvas(
  deps: Pick<RenderWorkerDeps, 'renderer' | 'shareCopier'>,
  run: CanvasRun,
  at: { index: number; canvas: Canvas },
): Promise<Result<ReelOutput, EngineError>> {
  const progress = canvasProgress(run, at);
  const { shareCopier } = deps;
  const renderShare = shareCopier === undefined ? 100 : RENDER_SHARE;
  const report = await deps.renderer.render({
    plan: run.plan,
    analysis: run.analysis,
    outPath: run.paths[at.index] ?? '',
    canvas: at.canvas,
    onProgress: (p) => {
      progress({ ...p, percent: (p.percent * renderShare) / 100 });
    },
    signal: run.signal,
  });
  if (!report.ok) return report;
  const output = { canvas: at.canvas, outputPath: report.value.outputPath, report: report.value };
  if (shareCopier === undefined) return ok(output);
  const shared = await shareCopier.make({
    reelPath: output.outputPath,
    sharePath: sharePathFor(output.outputPath),
    onProgress: (p) => {
      progress({ ...p, percent: RENDER_SHARE + (p.percent * (100 - RENDER_SHARE)) / 100 });
    },
    signal: run.signal,
  });
  if (!shared.ok) return shared;
  const outcome = shared.value;
  if (outcome.kind === 'made') return ok({ ...output, shareOutputPath: outcome.path });
  if (outcome.kind === 'not-needed') return ok({ ...output, shareOutputPath: output.outputPath });
  const issues = [...output.report.issues, outcome.issue];
  return ok({ ...output, report: { ...output.report, issues } });
}

/** Adds the cover of a clip plan; a failed cover is a warning, never a failed render. */
async function withCover(
  deps: CoverDeps & Pick<RenderWorkerDeps, 'renderer' | 'work'>,
  run: CanvasRun & { readonly planId: string },
  result: JobResult,
): Promise<Result<JobResult, EngineError>> {
  if (result.outputPath === undefined) return ok(result);
  const cover = await makeCover(deps, { ...run, reelPath: result.outputPath });
  if (cover === undefined) return ok(result);
  if (cover.ok) return ok({ ...result, coverPath: cover.value });
  if (cover.error.code === 'ABORTED') return cover;
  const warning = {
    severity: 'warning' as const,
    code: 'COVER_FAILED',
    path: '',
    message: `No cover image: ${cover.error.message}`,
    hint: 'The reel is fine; take a frame with look if you need a cover.',
  };
  return ok({ ...result, warnings: [...(result.warnings ?? []), warning] });
}

/** One progress bar over every canvas; the stage names the canvas when there are several. */
function canvasProgress(run: CanvasRun, at: { index: number; canvas: Canvas }): ProgressFn {
  const count = run.plan.canvases.length;
  return (p) => {
    run.onProgress({
      ...p,
      stage: count === 1 ? p.stage : `${at.canvas} ${p.stage}`,
      percent: (at.index * 100 + p.percent) / count,
    });
  };
}
