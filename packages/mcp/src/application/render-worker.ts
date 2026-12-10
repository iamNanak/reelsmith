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
import type { Job, JobResult, ReelOutput } from '../domain/job.js';
import type { RenderLook } from '../domain/render-look.js';
import { plainReelPath, reelFileNames, sharePathFor } from '../domain/naming.js';
import {
  applyRenderOptions,
  type AppliedOptions,
  type VoiceRequest,
} from '../domain/render-options.js';
import type { ProgressFn } from '../ports/clip-analyzer.port.js';
import type { ReelRenderer } from '../ports/reel-renderer.port.js';
import type { ShareCopier } from '../ports/share-copier.port.js';
import type { FileInspector, WorkStore } from '../ports/work-store.port.js';
import type { JobWorker } from './job-queue.js';
import { loadPlanAndAnalysis } from './render-reel.js';

export interface RenderWorkerDeps {
  readonly renderer: ReelRenderer;
  readonly files: FileInspector;
  readonly work: WorkStore;
  /** Makes the under-28 MB copy of each canvas; without one, no share copies are made. */
  readonly shareCopier?: ShareCopier;
}

/**
 * Renders a plan once per canvas, in plan order, into one file each: "take1.mp4" for 9:16
 * (exactly as in Phase 1) and "take1 16x9.mp4" and so on for the others. The paths are picked
 * together before the job starts, so a re-render never overwrites any of them.
 */
export function createRenderWorker(deps: RenderWorkerDeps): JobWorker {
  return {
    prepare: async (job) => {
      const plan = await deps.work.loadPlan(job.input.planId ?? '');
      return plan.ok ? ok(await outputPaths(deps.work, plan.value)) : plan;
    },
    run: (job, ctx) => runRender(deps, job, ctx),
    cleanup: async (job) => {
      const paths = job.outputPaths ?? (job.outputPath === undefined ? [] : [job.outputPath]);
      for (const path of paths) {
        await deps.work.removeFile(`${path}.part`);
        await deps.work.removeFile(`${sharePathFor(path)}.part`);
      }
    },
  };
}

/** Loads the plan, applies the render options (voice, censor) and look, then renders every canvas. */
async function runRender(
  deps: RenderWorkerDeps,
  job: Job,
  ctx: Parameters<JobWorker['run']>[1],
): Promise<Result<JobResult, EngineError>> {
  const loaded = await loadPlanAndAnalysis(deps, job.input.planId ?? '');
  if (!loaded.ok) {
    return loaded;
  }
  const paths = job.outputPaths ?? (job.outputPath === undefined ? [] : [job.outputPath]);
  const analysis = loaded.value.stored.analysis;
  const options = job.input.render ?? {};
  const applied = applyRenderOptions({ plan: loaded.value.plan, analysis, options });
  const { plan, voice } = applied;
  if (paths.length !== plan.canvases.length) {
    return err(engineError('INTERNAL', `Render job ${job.id} has no output path per canvas.`));
  }
  const look = job.input.look === undefined ? {} : { look: job.input.look };
  const run = { plan, analysis, paths, ...ctx, ...look, ...(voice === undefined ? {} : { voice }) };
  return withVoice(await renderCanvases(deps, run), applied);
}

async function outputPaths(work: WorkStore, plan: EditPlan): Promise<string[]> {
  const names = reelFileNames(plan.source.path, plan.canvases);
  const [only] = names;
  // One canvas: the Phase 1 naming ("take1 (2).mp4"), unchanged.
  return names.length === 1 && only !== undefined
    ? [await work.freeReelPath(only)]
    : work.freeReelPaths(names);
}

/** The render's voice summary and censor warnings, beside what the canvases report. */
function withVoice(
  result: Result<JobResult, EngineError>,
  applied: AppliedOptions,
): Result<JobResult, EngineError> {
  if (!result.ok) return result;
  const warnings = [...(result.value.warnings ?? []), ...applied.warnings];
  return ok({
    ...result.value,
    ...(applied.summary === undefined ? {} : { voice: applied.summary }),
    ...(warnings.length === 0 ? {} : { warnings }),
  });
}

interface CanvasRun {
  readonly plan: EditPlan;
  readonly voice?: VoiceRequest;
  readonly look?: RenderLook;
  readonly analysis: Analysis;
  readonly paths: readonly string[];
  readonly signal: AbortSignal;
  readonly onProgress: ProgressFn;
}

/** How much of each canvas's progress bar the render takes when a share copy may follow. */
const RENDER_SHARE = 95;

async function renderCanvases(
  deps: Pick<RenderWorkerDeps, 'renderer' | 'shareCopier' | 'files'>,
  run: CanvasRun,
): Promise<Result<JobResult, EngineError>> {
  const outputs: ReelOutput[] = [];
  const names = reelFileNames(run.plan.source.path, run.plan.canvases);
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
    ...(run.voice === undefined ? {} : { voice: run.voice }),
    ...(run.look === undefined ? {} : { look: run.look }),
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
