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
import { reelFileNames } from '../domain/naming.js';
import type { ProgressFn } from '../ports/clip-analyzer.port.js';
import type { ReelRenderer } from '../ports/reel-renderer.port.js';
import type { FileInspector, WorkStore } from '../ports/work-store.port.js';
import type { JobWorker } from './job-queue.js';
import { loadPlanAndAnalysis } from './render-reel.js';

export interface RenderWorkerDeps {
  readonly renderer: ReelRenderer;
  readonly files: FileInspector;
  readonly work: WorkStore;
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
      const run = { plan, analysis: stored.analysis, paths, signal, onProgress };
      return renderCanvases(deps.renderer, run);
    },
    cleanup: async (job) => {
      const paths = job.outputPaths ?? (job.outputPath === undefined ? [] : [job.outputPath]);
      for (const path of paths) {
        await deps.work.removeFile(`${path}.part`);
      }
    },
  };
}

async function outputPaths(work: WorkStore, plan: EditPlan): Promise<string[]> {
  const names = reelFileNames(plan.source.path, plan.canvases);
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
}

async function renderCanvases(
  renderer: ReelRenderer,
  run: CanvasRun,
): Promise<Result<JobResult, EngineError>> {
  const outputs: ReelOutput[] = [];
  for (const [index, canvas] of run.plan.canvases.entries()) {
    const report = await renderer.render({
      plan: run.plan,
      analysis: run.analysis,
      outPath: run.paths[index] ?? '',
      canvas,
      onProgress: canvasProgress(run, { index, canvas }),
      signal: run.signal,
    });
    if (!report.ok) {
      return report;
    }
    outputs.push({ canvas, outputPath: report.value.outputPath, report: report.value });
  }
  const [first] = outputs;
  if (first === undefined) {
    return err(engineError('INTERNAL', 'The plan has no canvases.'));
  }
  return ok({ outputPath: first.outputPath, report: first.report, outputs });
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
