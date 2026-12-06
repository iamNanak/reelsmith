import { readFileSync } from 'node:fs';
import {
  AnalysisSchema,
  buildTimeline,
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type Timeline,
} from '@reelsmith/schema';

const EXAMPLES = new URL('../../../../docs/examples/', import.meta.url);

function readJson(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, EXAMPLES), 'utf8'));
}

export interface BillboardExample {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly timeline: Timeline;
}

/** docs/examples/billboard-plan.json + billboard-analysis.json, parsed with the real schema. */
export function billboardExample(): BillboardExample {
  const parsed = parseEditPlan(readJson('billboard-plan.json'));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  const analysis = AnalysisSchema.parse(readJson('billboard-analysis.json'));
  return { plan: parsed.value, analysis, timeline: buildTimeline(parsed.value, analysis) };
}
