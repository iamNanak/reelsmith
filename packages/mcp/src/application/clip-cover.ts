import {
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { coverPlan, coverWindow } from '../domain/clip-plan.js';
import { coverPathFor } from '../domain/naming.js';
import type { ClipStore } from '../ports/clip-store.port.js';
import type { FrameGrabber } from '../ports/frame-grabber.port.js';
import type { ReelRenderer } from '../ports/reel-renderer.port.js';
import type { WorkStore } from '../ports/work-store.port.js';

/** Longest edge of the cover JPEG: the reel's own size. */
const COVER_EDGE_PX = 1920;

export interface CoverDeps {
  readonly clips: ClipStore;
  readonly grabber: FrameGrabber;
}

export interface CoverRun {
  readonly planId: string;
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** The reel the cover goes beside (the plan's first canvas). */
  readonly reelPath: string;
  readonly signal: AbortSignal;
}

/**
 * The cover of a clip plan, when clip_to_plan asked for one: a short render of the plan around
 * the best-face keyframe with the title as the hook card (the engine draws it, as in the reel),
 * one frame of it saved as "<reel> cover.jpg". Undefined when the plan has no cover.
 */
export async function makeCover(
  deps: CoverDeps & { readonly renderer: ReelRenderer; readonly work: WorkStore },
  run: CoverRun,
): Promise<Result<string, EngineError> | undefined> {
  const info = await deps.clips.loadPlanInfo({ analysisId: run.analysis.id, planId: run.planId });
  const cover = info?.cover;
  if (cover === undefined) return undefined;
  const window = coverWindow(run.analysis, cover.keyframeMs);
  const tempPath = `${deps.work.workDir}/${run.analysis.id}/cover-${run.planId}.mp4`;
  const rendered = await deps.renderer.render({
    plan: coverPlan(run.plan, window, run.analysis),
    analysis: run.analysis,
    outPath: tempPath,
    ...(run.plan.canvases[0] === undefined ? {} : { canvas: run.plan.canvases[0] }),
    signal: run.signal,
  });
  if (!rendered.ok) return rendered;
  const stills = await deps.grabber.grab({
    path: tempPath,
    atMs: [window.grabMs],
    maxSize: COVER_EDGE_PX,
  });
  await deps.work.removeFile(tempPath);
  if (!stills.ok) return stills;
  const still = stills.value[0];
  if (still === undefined) return err(engineError('COVER_FAILED', 'No frame for the cover.'));
  const coverPath = coverPathFor(run.reelPath);
  const written = await deps.clips.writeImage(coverPath, still.jpeg);
  return written.ok ? ok(coverPath) : written;
}
