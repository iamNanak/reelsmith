import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';
import { craftIssues } from '../domain/craft-issues.js';
import { footageIssues } from '../domain/footage-issues.js';
import { openingIssues } from '../domain/opening-issues.js';
import { pacingIssues } from '../domain/pacing-issues.js';

export interface CraftCheckInput {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly featuredSlot: boolean;
  readonly brandTerms: readonly string[];
}

/** Craft, pacing, opening and footage hints: warnings only, never errors. */
export function allCraftIssues(input: CraftCheckInput): PlanIssue[] {
  const { plan, analysis } = input;
  return [
    ...craftIssues(input),
    ...pacingIssues({ plan, analysis }),
    ...openingIssues({ plan, analysis }),
    ...footageIssues(plan, analysis),
  ];
}
