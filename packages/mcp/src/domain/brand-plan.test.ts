import { describe, expect, it } from 'vitest';
import { exampleAnalysis, examplePlan } from '../../test/fixtures.js';
import { withBrandTerms } from './brand-plan.js';

const analysis = exampleAnalysis();

describe('withBrandTerms', () => {
  it('adds a caption dictionary rule for each brand term heard in the kept words', () => {
    const plan = examplePlan();
    const { plan: next, added } = withBrandTerms({
      plan,
      analysis,
      terms: [{ term: 'STORE' }, { term: 'Nobodyz', soundsLike: ['nobody tells'] }],
    });
    expect(added).toEqual([
      { from: 'Nobody tells', to: 'Nobodyz' },
      { from: 'store', to: 'STORE' },
    ]);
    expect(next.captions.replace).toEqual(added);
  });

  it('never overrides the agent: its rules, its per-word overrides and cut words stay as they are', () => {
    const plan = examplePlan({
      captions: {
        enabled: true,
        emphasis: [],
        overrides: [{ word: 11, text: '100' }],
        replace: [{ from: 'store', to: 'Store' }],
      },
    });
    const { plan: next, added } = withBrandTerms({
      plan,
      analysis,
      terms: [{ term: 'STORE' }, { term: 'HUNDRED' }, { term: 'Ummm', soundsLike: ['um'] }],
    });
    expect(added).toEqual([]);
    expect(next).toBe(plan);
  });

  it('passes the plan through with no terms', () => {
    const plan = examplePlan();
    expect(withBrandTerms({ plan, analysis, terms: [] }).plan).toBe(plan);
  });
});
