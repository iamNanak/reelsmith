// The first plan for a freshly analysed clip, and the plan checks the viewer runs (reused here so
// issues show on the timeline as soon as a plan loads).
import { checkPlanSlotAnchors } from '@reelsmith/render/plan-checks';
import * as schema from '@reelsmith/schema';
import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';

/** Mural when the server lists it (list_assets lists only styles that render), else the first. */
export function starterStyleId(styles: readonly { readonly id: string }[]): string {
  return styles.find((style) => style.id === 'mural')?.id ?? styles[0]?.id ?? 'mural';
}

/** A plain starting point: suggested cuts, captions on, one featured word. The user edits on. */
export function starterPlan(analysis: Analysis, styleId: string): Record<string, unknown> {
  const words = analysis.transcript.words;
  const pick = words.find((w) => !w.filler && w.text.replace(/\W/g, '').length >= 4) ?? words[0];
  const featured =
    pick === undefined ? [] : [{ id: 'f-1', anchor: { startWord: pick.i, endWord: pick.i } }];
  return {
    version: 1,
    source: { kind: 'clip', path: analysis.media.path, analysisId: analysis.id },
    canvases: ['9:16'],
    cuts: analysis.suggestedCuts,
    captions: { enabled: true },
    style: { id: styleId, slots: featured.length === 0 ? {} : { featured } },
  };
}

/** plan_edit's order: slot anchors only once the plan matches the analysis. */
export function localIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  try {
    const issues = schema.checkPlanAgainstAnalysis(plan, analysis);
    if (schema.hasErrors(issues)) return [...issues];
    return [...issues, ...checkPlanSlotAnchors(plan, analysis)];
  } catch {
    return [];
  }
}

/** Server warnings first, then local checks it did not already report. */
export function mergeIssues(
  server: readonly PlanIssue[],
  local: readonly PlanIssue[],
): PlanIssue[] {
  const seen = new Set(server.map((i) => `${i.code}|${i.path}`));
  return [...server, ...local.filter((i) => !seen.has(`${i.code}|${i.path}`))];
}

export function timelineOf(plan: EditPlan | undefined, analysis: Analysis | undefined) {
  if (plan === undefined || analysis === undefined) return undefined;
  try {
    return schema.buildTimeline(plan, analysis);
  } catch {
    return undefined;
  }
}
