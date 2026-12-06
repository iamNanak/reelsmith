// Keeps the example files in docs/examples valid as the contract evolves.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AnalysisSchema } from '../src/domain/analysis.js';
import { buildTimeline } from '../src/domain/build-timeline.js';
import { checkPlanAgainstAnalysis } from '../src/domain/check-plan-against-analysis.js';
import { EditPlanSchema } from '../src/domain/edit-plan.js';
import { parseEditPlan } from '../src/domain/parse-edit-plan.js';

const examplesDir = path.resolve(import.meta.dirname, '../../../docs/examples');

function readExample(fileName: string): unknown {
  return JSON.parse(readFileSync(path.join(examplesDir, fileName), 'utf8'));
}

describe('docs/examples', () => {
  const planResult = EditPlanSchema.safeParse(readExample('billboard-plan.json'));
  const analysisResult = AnalysisSchema.safeParse(readExample('billboard-analysis.json'));

  it('billboard-analysis.json is a valid Analysis', () => {
    expect(analysisResult.error).toBeUndefined();
    expect(analysisResult.success).toBe(true);
  });

  it('billboard-plan.json is a valid EditPlan', () => {
    expect(planResult.error).toBeUndefined();
    expect(planResult.success).toBe(true);
  });

  it('the plan is bound to the example analysis and its clip', () => {
    expect(planResult.data?.source.analysisId).toBe(analysisResult.data?.id);
    expect(planResult.data?.source.path).toBe(analysisResult.data?.media.path);
  });

  it('the plan passes every check, with no errors or warnings', () => {
    const parsed = parseEditPlan(readExample('billboard-plan.json'));
    if (!parsed.ok || analysisResult.data === undefined) {
      throw new Error('example plan or analysis did not parse');
    }
    expect(checkPlanAgainstAnalysis(parsed.value, analysisResult.data)).toEqual([]);
    expect(buildTimeline(parsed.value, analysisResult.data).durationMs).toBe(9000 - 550 - 1500);
  });
});
