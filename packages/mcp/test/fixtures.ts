import { readFileSync } from 'node:fs';
import { AnalysisSchema, parseEditPlan, type Analysis, type EditPlan } from '@reelsmith/schema';

const examples = new URL('../../../docs/examples/', import.meta.url);

export const EXAMPLE_ANALYSIS_PATH = new URL('billboard-analysis.json', examples).pathname;

export function exampleAnalysis(): Analysis {
  return AnalysisSchema.parse(JSON.parse(readFileSync(EXAMPLE_ANALYSIS_PATH, 'utf8')));
}

export function examplePlanJson(): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL('billboard-plan.json', examples), 'utf8')) as Record<
    string,
    unknown
  >;
}

export function examplePlan(over: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({ ...examplePlanJson(), ...over });
  if (!parsed.ok) {
    throw new Error(JSON.stringify(parsed.error));
  }
  return parsed.value;
}
