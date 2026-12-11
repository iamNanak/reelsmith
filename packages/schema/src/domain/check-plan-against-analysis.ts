import type { Analysis } from './analysis.js';
import { checkCaptionWords } from './analysis-check-captions.js';
import { brollIssues } from './analysis-check-broll.js';
import { gradeRangeIssues } from './analysis-check-grade.js';
import { splitIssues } from './analysis-check-split.js';
import { stageIssues } from './analysis-check-stage.js';
import { checkPlanExtras } from './analysis-check-extras.js';
import { checkCutsAgainstWords } from './analysis-check-cuts.js';
import { checkCutRanges } from './analysis-check-ranges.js';
import { checkCaptionReplace } from './analysis-check-replace.js';
import { checkCaptionTranslation } from './analysis-check-translation.js';
import { buildTimeline } from './build-timeline.js';
import { mergeCutRanges } from './cut-spans.js';
import type { EditPlan } from './edit-plan.js';
import type { PlanIssue } from './issues.js';

/**
 * Checks a structurally valid plan against the analysis it was written from.
 * Renderer capabilities (canvas support, person masks, style slots) are checked elsewhere.
 * When the plan belongs to a different analysis, only that mismatch is reported, because
 * its word indexes and times refer to another transcript.
 */
export function checkPlanAgainstAnalysis(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const mismatch = sourceIssues(plan, analysis);
  if (mismatch.length > 0) {
    return mismatch;
  }
  const { media, transcript } = analysis;
  const { cuts, captions } = plan;
  const { words } = transcript;
  const timeline = buildTimeline(plan, analysis);
  const spans = mergeCutRanges(
    cuts.map((cut) => cut.range),
    media.durationMs,
  );
  return [
    ...checkCutRanges({ cuts, durationMs: media.durationMs }),
    ...checkCutsAgainstWords({ cuts, spans, words }),
    ...checkCaptionWords({ captions, spans, media, words }),
    ...checkCaptionReplace({ captions, kept: timeline.words.flatMap((w) => words[w.i] ?? []) }),
    ...checkCaptionTranslation({ captions, words, kept: timeline.words }),
    ...checkPlanExtras({ plan, durationMs: media.durationMs, spans, words }),
    ...gradeRangeIssues({ grade: plan.grade, timeline, wordCount: words.length }),
    ...splitIssues({ plan, timeline }),
    ...brollIssues({ plan, timeline, masks: analysis.masks, wordCount: words.length }),
    ...stageIssues({ plan, timeline, masks: analysis.masks, wordCount: words.length }),
  ];
}

const RERUN_HINT = 'Run analyze again on this clip and use the new analysisId in the plan.';

function sourceIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const issues: PlanIssue[] = [];
  if (plan.source.analysisId !== analysis.id) {
    issues.push({
      severity: 'error',
      code: 'ANALYSIS_MISMATCH',
      path: 'source.analysisId',
      message: `The plan uses analysis "${plan.source.analysisId}", but this analysis is "${analysis.id}".`,
      hint: RERUN_HINT,
    });
  }
  if (plan.source.path !== analysis.media.path) {
    issues.push({
      severity: 'error',
      code: 'ANALYSIS_MISMATCH',
      path: 'source.path',
      message: `The plan edits "${plan.source.path}", but this analysis is of "${analysis.media.path}".`,
      hint: RERUN_HINT,
    });
  }
  return issues;
}
