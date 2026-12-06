import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import type { Job } from '../domain/job.js';
import { reelFileName } from '../domain/naming.js';
import type { ReelRenderer } from '../ports/reel-renderer.port.js';
import type { FileInspector, StoredAnalysis, WorkStore } from '../ports/work-store.port.js';
import { checkClipFresh } from './clip-freshness.js';
import type { JobQueue, JobWorker } from './job-queue.js';

export interface RenderDeps {
  readonly renderer: ReelRenderer;
  readonly files: FileInspector;
  readonly work: WorkStore;
  readonly queue: JobQueue;
}

const GIB = 1024 ** 3;

/** A render needs room for the output and temporary files: about 3× the clip plus 1 GB. */
function requiredFreeBytes(clipBytes: number): number {
  return 3 * clipBytes + GIB;
}

/**
 * Queues a render of a stored plan. The same planId returns the same job (queued, running or
 * done) unless `force` is set. Checks run before queueing so the agent hears about a changed
 * clip or a full disk at once instead of after waiting in the queue.
 */
export async function submitRender(
  deps: RenderDeps,
  req: { planId: string; force?: boolean | undefined },
): Promise<Result<Job, EngineError>> {
  const force = req.force === true;
  const existing = force ? undefined : await deps.queue.findReusable(req.planId);
  if (existing !== undefined) {
    return ok(existing);
  }
  const loaded = await loadPlanAndAnalysis(deps, req.planId);
  if (!loaded.ok) {
    return loaded;
  }
  const space = await checkFreeSpace(deps, loaded.value.stored);
  if (!space.ok) {
    return space;
  }
  return ok(
    await deps.queue.submit({
      kind: 'render',
      key: req.planId,
      input: { planId: req.planId },
      force,
    }),
  );
}

async function loadPlanAndAnalysis(
  deps: Pick<RenderDeps, 'work' | 'files'>,
  planId: string,
): Promise<Result<{ plan: EditPlan; stored: StoredAnalysis }, EngineError>> {
  const plan = await deps.work.loadPlan(planId);
  if (!plan.ok) {
    return plan;
  }
  const stored = await deps.work.loadAnalysis(plan.value.source.analysisId);
  if (!stored.ok) {
    return stored;
  }
  const fresh = await checkClipFresh(deps.files, stored.value);
  return fresh.ok ? ok({ plan: plan.value, stored: stored.value }) : fresh;
}

async function checkFreeSpace(
  deps: Pick<RenderDeps, 'work' | 'files'>,
  stored: StoredAnalysis,
): Promise<Result<void, EngineError>> {
  const free = await deps.files.freeBytes(deps.work.reelsDir);
  const needed = requiredFreeBytes(stored.analysis.media.sizeBytes);
  if (free >= needed) {
    return ok(undefined);
  }
  return err(
    engineError(
      'DISK_FULL',
      `Not enough free space in ${deps.work.reelsDir}: ${gb(free)} free, about ${gb(needed)} needed.`,
      'Free some disk space (or set REELSMITH_HOME to a bigger drive) and call render again.',
    ),
  );
}

function gb(bytes: number): string {
  return `${(bytes / GIB).toFixed(1)} GB`;
}

export function createRenderWorker(deps: Omit<RenderDeps, 'queue'>): JobWorker {
  return {
    prepare: async (job) => {
      const plan = await deps.work.loadPlan(job.input.planId ?? '');
      return plan.ok
        ? ok(await deps.work.freeReelPath(reelFileName(plan.value.source.path)))
        : plan;
    },
    run: async (job, { signal, onProgress }) => {
      const loaded = await loadPlanAndAnalysis(deps, job.input.planId ?? '');
      if (!loaded.ok) {
        return loaded;
      }
      const outPath = job.outputPath;
      if (outPath === undefined) {
        return err(engineError('INTERNAL', `Render job ${job.id} has no output path.`));
      }
      const { plan, stored } = loaded.value;
      const report = await deps.renderer.render({
        plan,
        analysis: stored.analysis,
        outPath,
        onProgress,
        signal,
      });
      return report.ok ? ok({ outputPath: report.value.outputPath, report: report.value }) : report;
    },
    cleanup: async (job) => {
      if (job.outputPath !== undefined) {
        await deps.work.removeFile(`${job.outputPath}.part`);
      }
    },
  };
}
