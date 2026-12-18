import type { Analysis, Canvas, EditPlan, PlanIssue, RenderReport } from '@reelsmith/schema';
import { LOOP_MAX_MS } from '../domain/loop-issues.js';
import { hookSlot } from '../domain/pacing-issues.js';
import { loopMismatch } from '../domain/loop-frames.js';
import type { Box } from '../domain/safe-zones.js';
import type { FramePixels } from '../ports/broll-research.port.js';
import type { VisualCatalog } from '../ports/catalog.port.js';
import type { WorkStore } from '../ports/work-store.port.js';
import { captionBoxes, talkingHeadCheck } from './talking-head-check.js';

export interface OutputQaDeps {
  readonly work: Pick<WorkStore, 'loadFaceTrack'>;
  /** The style's caption band, for the app safe zones; without it they are skipped. */
  readonly visuals?: Pick<VisualCatalog, 'captionBox'>;
  /** Reads the rendered reel's first and last frames; without it the loop check is skipped. */
  readonly pixels?: Pick<FramePixels, 'read'>;
}

export interface OutputQaRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly signal?: AbortSignal;
  readonly canvas: Canvas;
  readonly report: RenderReport;
}

/** Small frames are enough to compare the two ends. */
const LOOP_FRAME_WIDTH = 64;

/**
 * Output QA: the talking-head limits and app safe zones, checked again on the rendered canvas,
 * and for short reels whether the last frame loops back into the first. Warnings only.
 */
export async function outputQa(deps: OutputQaDeps, req: OutputQaRequest): Promise<PlanIssue[]> {
  const boxes =
    deps.visuals === undefined
      ? new Map<Canvas, Box>()
      : await captionBoxes(deps.visuals, { plan: req.plan, canvases: [req.canvas] });
  const issues = await talkingHeadCheck(deps.work, {
    plan: req.plan,
    analysis: req.analysis,
    boxes,
    canvases: [req.canvas],
  });
  const loop = await loopCheck(deps.pixels, req);
  return [...issues, ...loop].map((issue) => ({
    ...issue,
    message: `Output QA: ${issue.message}`,
  }));
}

/** First vs last frame of a short reel; a failed read adds nothing and never fails the job. */
async function loopCheck(
  pixels: OutputQaDeps['pixels'],
  { report, signal, plan }: OutputQaRequest,
): Promise<PlanIssue[]> {
  // Only reels under LOOP_MAX_MS replay into their opening. A hook card makes frame 0 the cover
  // by design, so the last frame is not meant to match it.
  if (pixels === undefined || report.durationMs >= LOOP_MAX_MS || hookSlot(plan) !== undefined) {
    return [];
  }
  const frameMs = (1000 * report.frameRate.den) / report.frameRate.num;
  const lastMs = Math.max(0, Math.floor(report.durationMs - frameMs));
  try {
    const read = await pixels.read({
      path: report.outputPath,
      atMs: [0, lastMs],
      width: LOOP_FRAME_WIDTH,
      signal,
    });
    if (!read.ok) return [];
    const [first, last] = read.value;
    if (first === undefined || last === undefined) return [];
    const issue = loopMismatch(first, last);
    return issue === undefined ? [] : [issue];
  } catch {
    // Deliberately swallowed, a cancelled read (the job's signal) included: QA never fails a render.
    return [];
  }
}
