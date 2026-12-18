import { drawsTranslation } from '@reelsmith/render';
import type { Analysis, Canvas, EditPlan, PlanIssue } from '@reelsmith/schema';
import { faceCircleFullScreen } from '../domain/face-circle-fallback.js';
import { safeZoneIssues, type Box } from '../domain/safe-zones.js';
import { talkingHeadIssues } from '../domain/talking-head-limits.js';
import type { VisualCatalog } from '../ports/catalog.port.js';
import type { WorkStore } from '../ports/work-store.port.js';

export interface TalkingHeadRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** Caption bands by canvas; the 9:16 one is checked against the apps' UI. */
  readonly boxes: ReadonlyMap<Canvas, Box>;
  /** The canvases the reel is drawn on; default the plan's (output QA: the rendered one). */
  readonly canvases?: readonly Canvas[];
}

/**
 * Talking-head budgets, real look-aways and app safe zones, as warnings only. A face-circle the
 * caption band (or the canvas) forces full-screen counts as full-screen in the budgets.
 */
export async function talkingHeadCheck(
  work: Pick<WorkStore, 'loadFaceTrack'>,
  { plan, analysis, boxes, canvases }: TalkingHeadRequest,
): Promise<PlanIssue[]> {
  const faceTrack = await work.loadFaceTrack(analysis.id);
  const frames = { bands: boxes, ...(canvases === undefined ? {} : { canvases }) };
  const limits = talkingHeadIssues({
    plan,
    analysis,
    fullScreen: faceCircleFullScreen(plan, frames),
    ...(faceTrack === undefined ? {} : { faceTrack }),
  });
  return [...limits, ...safeZoneIssues(boxes)];
}

/**
 * Render's caption band per canvas, for the plan's caption preset, tweaks and translation
 * block; none when captions are off. One call per canvas, shared by every check.
 */
export async function captionBoxes(
  visuals: Pick<VisualCatalog, 'captionBox'>,
  req: { plan: EditPlan; canvases: readonly Canvas[] },
): Promise<Map<Canvas, Box>> {
  const { plan } = req;
  const boxes = new Map<Canvas, Box>();
  if (!plan.captions.enabled) return boxes;
  const choice = { ...plan.captions, bilingual: drawsTranslation(plan.captions) };
  for (const canvas of req.canvases) {
    const box = await visuals.captionBox(plan.style.id, canvas, choice);
    if (box !== undefined) boxes.set(canvas, box);
  }
  return boxes;
}
