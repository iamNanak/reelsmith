// Turns the raw plan text plus the analysis into everything the panels show.
// A namespace import (not named imports) so a function the schema has not exported yet
// fails only the panel that calls it, instead of failing the whole module graph.
import { checkPlanSlotAnchors } from '@reelsmith/render/plan-checks';
import * as schema from '@reelsmith/schema';
import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';

export type Timeline = ReturnType<typeof schema.buildTimeline>;

export interface ViewModel {
  readonly analysis: Analysis;
  readonly plan: EditPlan | undefined;
  /** Parse issues, then (when the plan parses) the checks against the analysis and slot anchors. */
  readonly issues: () => readonly PlanIssue[];
  /** Lazy, so a bug in a schema function only breaks the panels that call it. */
  readonly timeline: () => Timeline | undefined;
}

export function parseAnalysis(text: string): Analysis {
  return schema.AnalysisSchema.parse(JSON.parse(text));
}

function readJson(text: string): { ok: true; value: unknown } | { ok: false; issue: PlanIssue } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      issue: { severity: 'error', code: 'INVALID_JSON', path: '', message },
    };
  }
}

export function buildViewModel(planText: string, analysis: Analysis): ViewModel {
  const json = readJson(planText);
  if (!json.ok) {
    return { analysis, plan: undefined, issues: () => [json.issue], timeline: () => undefined };
  }
  const parsed = schema.parseEditPlan(json.value);
  if (!parsed.ok) {
    return { analysis, plan: undefined, issues: () => parsed.error, timeline: () => undefined };
  }
  const plan = parsed.value;
  let cached: Timeline | undefined;
  return {
    analysis,
    plan,
    issues: () => planIssues(plan, analysis),
    timeline: () => (cached ??= schema.buildTimeline(plan, analysis)),
  };
}

/** plan_edit's order: slot anchors only once the plan matches the analysis. */
function planIssues(plan: EditPlan, analysis: Analysis): readonly PlanIssue[] {
  const issues = schema.checkPlanAgainstAnalysis(plan, analysis);
  if (schema.hasErrors(issues)) return issues;
  return [...issues, ...checkPlanSlotAnchors(plan, analysis)];
}
