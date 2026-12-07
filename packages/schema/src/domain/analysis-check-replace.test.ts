import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { checkPlanAgainstAnalysis } from './check-plan-against-analysis.js';
import type { EditPlanInput } from './edit-plan.js';

// Fixture words: So today [um, cut] I want to show you something big.
function check(captions: EditPlanInput['captions']) {
  return checkPlanAgainstAnalysis(parsedPlan({ captions }), parsedAnalysis());
}

describe('caption dictionary checks', () => {
  it('accepts a rule that matches kept words', () => {
    expect(check({ replace: [{ from: 'show you', to: 'show ya' }] })).toEqual([]);
  });

  it('warns about a rule that matches nothing, or only across a cut word', () => {
    expect(
      check({
        replace: [
          { from: 'Wicked Club', to: 'Wiki Club' },
          { from: 'today um', to: 'today' },
        ],
      }),
    ).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'REPLACE_NO_MATCH',
        path: 'captions.replace[0].from',
        hint: expect.stringContaining('transcript') as unknown,
      }),
      expect.objectContaining({ code: 'REPLACE_NO_MATCH', path: 'captions.replace[1].from' }),
    ]);
  });

  it('warns when a per-word override blocks a rule', () => {
    expect(
      check({
        overrides: [{ word: 9, text: 'BIG' }],
        replace: [{ from: 'something big', to: 'a surprise' }],
      }),
    ).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'REPLACE_SKIPPED_OVERRIDE',
        path: 'captions.replace[0]',
        message: expect.stringContaining('word 9') as unknown,
      }),
    ]);
  });

  it('warns when two rules match the same words and names the winner', () => {
    expect(
      check({
        replace: [
          { from: 'want to', to: 'wanna' },
          { from: 'to show you', to: '2 show u' },
        ],
      }),
    ).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'REPLACE_OVERLAP',
        path: 'captions.replace[1]',
        message: expect.stringContaining('captions.replace[0]') as unknown,
      }),
    ]);
  });
});
