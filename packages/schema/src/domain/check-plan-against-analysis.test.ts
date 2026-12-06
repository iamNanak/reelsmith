import { describe, expect, it } from 'vitest';
import { analysisInput, parsedAnalysis, parsedPlan, planInput } from '../../test/fixtures.js';
import { checkPlanAgainstAnalysis } from './check-plan-against-analysis.js';

const codes = (issues: { code: string }[]) => issues.map((issue) => issue.code);

describe('checkPlanAgainstAnalysis', () => {
  it('accepts the fixture plan against its analysis', () => {
    expect(checkPlanAgainstAnalysis(parsedPlan(), parsedAnalysis())).toEqual([]);
  });

  it('flags a plan made from a different analysis run, and checks nothing else', () => {
    const plan = parsedPlan({
      source: { ...planInput.source, analysisId: 'an-0002' },
      captions: { emphasis: [99] },
    });

    expect(checkPlanAgainstAnalysis(plan, parsedAnalysis())).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'ANALYSIS_MISMATCH',
        path: 'source.analysisId',
        hint: expect.stringContaining('analyze') as unknown,
      }),
    ]);
  });

  it('flags a plan whose source path differs from the analysed file', () => {
    const plan = parsedPlan({ source: { ...planInput.source, path: '/clips/take2.mov' } });

    expect(checkPlanAgainstAnalysis(plan, parsedAnalysis())).toEqual([
      expect.objectContaining({ code: 'ANALYSIS_MISMATCH', path: 'source.path' }),
    ]);
  });

  it('collects range, cut and caption issues together', () => {
    const plan = parsedPlan({
      cuts: [{ id: 'c-0', range: { startMs: 1400, endMs: 9000 }, reason: 'manual' }],
      captions: { emphasis: [10] },
    });
    const analysis = parsedAnalysis({ media: { ...analysisInput.media, durationMs: 8000 } });

    expect(codes(checkPlanAgainstAnalysis(plan, analysis)).sort()).toEqual([
      'CUT_SPLITS_WORD',
      'OUT_OF_RANGE',
      'WORD_OUT_OF_RANGE',
    ]);
  });
});
