import type { FrameRate, PlanIssue, RenderReport } from '@reelsmith/schema';
import { shownCaptionEvents } from '../domain/caption-hidden.js';
import { frameStartMs } from '../domain/frame-clock.js';
import { hiddenCueRanges } from './broll-render.js';
import type { FramePasses } from './frame-passes.js';
import { passIssues } from './pass-issues.js';
import type { PreparedRender } from './prepare-render.js';
import type { RenderScene } from './render-scene.js';
import { reportCues } from './report-cues.js';

export interface Drawn {
  readonly frames: number;
  readonly passes: FramePasses;
  readonly issues: readonly PlanIssue[];
}

export interface ReportContext {
  readonly prepared: PreparedRender;
  readonly scene: RenderScene;
  readonly drawn: Drawn;
  /** validateBroll's warnings (empty without B-roll). */
  readonly brollChecks: readonly PlanIssue[];
  readonly outputPath: string;
  readonly renderMs: number;
}

/** The render's report: timings, shown captions and cues, and every warning on the way. */
export function buildReport(rate: FrameRate, context: ReportContext): RenderReport {
  const { prepared, drawn } = context;
  const cues = reportCues(prepared.cues, hiddenCueRanges(drawn.passes));
  return {
    version: 1,
    outputPath: context.outputPath,
    durationMs: Math.round(frameStartMs(rate, drawn.frames)),
    frameRate: rate,
    frames: drawn.frames,
    captionEvents: shownCaptionEvents(
      prepared.captionUnits,
      rate,
      context.scene.captionHiddenRanges,
    ),
    cueEvents: cues.events,
    stageMs: { render: context.renderMs },
    issues: [
      ...prepared.issues,
      ...context.scene.issues,
      ...context.brollChecks,
      ...drawn.issues,
      ...passIssues(drawn.passes),
      ...cues.issues,
    ],
  };
}
