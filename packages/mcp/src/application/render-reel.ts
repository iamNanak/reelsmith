import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import type { Job } from '../domain/job.js';
import { hasRenderOptions, renderJobKey, type RenderOptions } from '../domain/render-options.js';
import { activeLook, checkLook, renderKey, type RenderLook } from '../domain/render-look.js';
import type { ReelRenderer } from '../ports/reel-renderer.port.js';
import type { FileInspector, StoredAnalysis, WorkStore } from '../ports/work-store.port.js';
import { checkClipFresh } from './clip-freshness.js';
import type { JobQueue } from './job-queue.js';

export interface RenderDeps {
  readonly renderer: ReelRenderer;
  readonly files: FileInspector;
  readonly work: WorkStore;
  readonly queue: JobQueue;
}

const GIB = 1024 ** 3;

/** Room for one share copy (just under 28 MB) per canvas. */
const SHARE_COPY_BYTES = 28_000_000;

/**
 * A render needs room for the output and temporary files: about 3× the clip plus 1 GB, and a
 * share copy per canvas.
 */
function requiredFreeBytes(clipBytes: number, canvases: number): number {
  return 3 * clipBytes + GIB + canvases * SHARE_COPY_BYTES;
}

/**
 * Queues a render of a stored plan. The same planId and options return the same job (queued,
 * running or done) unless `force` is set. Checks run before queueing so the agent hears about a changed
 * clip or a full disk at once instead of after waiting in the queue.
 */
export async function submitRender(
  deps: RenderDeps,
  req: {
    planId: string;
    force?: boolean | undefined;
    options?: RenderOptions | undefined;
    look?: RenderLook | undefined;
  },
): Promise<Result<Job, EngineError>> {
  const force = req.force === true;
  const checked = checkLook(req.look ?? {});
  if (!checked.ok) return checked;
  const options = req.options ?? {};
  const look = activeLook(checked.value);
  const key = renderKey(renderJobKey(req.planId, options), look);
  const existing = force ? undefined : await deps.queue.findReusable(key);
  if (existing !== undefined) {
    return ok(existing);
  }
  const loaded = await loadPlanAndAnalysis(deps, req.planId);
  if (!loaded.ok) {
    return loaded;
  }
  const space = await checkFreeSpace(deps, loaded.value);
  if (!space.ok) {
    return space;
  }
  return ok(
    await deps.queue.submit({
      kind: 'render',
      key,
      input: renderInput(req.planId, { options, look }),
      force,
    }),
  );
}

/** The job's input: sound options and look only when they change the render. */
function renderInput(
  planId: string,
  extra: { options: RenderOptions; look: RenderLook },
): Job['input'] {
  return {
    planId,
    ...(hasRenderOptions(extra.options) ? { render: extra.options } : {}),
    ...(Object.keys(extra.look).length === 0 ? {} : { look: extra.look }),
  };
}

export async function loadPlanAndAnalysis(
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
  loaded: { plan: EditPlan; stored: StoredAnalysis },
): Promise<Result<void, EngineError>> {
  const free = await deps.files.freeBytes(deps.work.reelsDir);
  const clipBytes = loaded.stored.analysis.media.sizeBytes;
  const needed = requiredFreeBytes(clipBytes, loaded.plan.canvases.length);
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
