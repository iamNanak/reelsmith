import type { EditPlan, PlanIssue, Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { barePlan, richPlan } from '../../../test/fixtures/plans.js';
import type { EditCommand } from '../edit-command.js';
import { clearCaptionReplace, setCaptionReplace } from './caption.command.js';

function applied(plan: EditPlan, prepared: Result<EditCommand, PlanIssue[]>): EditPlan {
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.error));
  const result = prepared.value.apply(plan);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

describe('caption dictionary commands', () => {
  it('adds a rule and describes it in plain words', () => {
    const plan = barePlan();
    const command = setCaptionReplace(plan, { from: 'Wicked Club', to: 'Wiki Club' });
    expect(command.ok && command.value.description).toBe(
      'Set caption dictionary "Wicked Club" → "Wiki Club"',
    );
    expect(applied(plan, command).captions.replace).toEqual([
      { from: 'Wicked Club', to: 'Wiki Club' },
    ]);
  });

  it('updates the rule with the same words in place, ignoring case and punctuation', () => {
    const plan = applied(barePlan(), setCaptionReplace(barePlan(), { from: 'a b', to: 'AB' }));
    const withTwo = applied(plan, setCaptionReplace(plan, { from: 'c', to: 'C' }));
    const next = applied(withTwo, setCaptionReplace(withTwo, { from: 'A B.', to: 'A-B' }));
    expect(next.captions.replace).toEqual([
      { from: 'A B.', to: 'A-B' },
      { from: 'c', to: 'C' },
    ]);
  });

  it('refuses an edit that changes nothing, and schema problems with their path', () => {
    const plan = richPlan();
    const same = setCaptionReplace(plan, { from: 'word3 word4', to: 'Word 3-4' });
    expect(same.ok ? [] : same.error.map((issue) => issue.code)).toEqual(['NO_CHANGE']);
    const blank = setCaptionReplace(plan, { from: 'x', to: '  ' });
    expect(blank.ok ? [] : blank.error.map((issue) => issue.path)).toContain(
      'captions.replace[1].to',
    );
  });

  it('clears a rule by its words', () => {
    const plan = richPlan();
    const command = clearCaptionReplace(plan, { from: 'Word3 WORD4' });
    expect(command.ok && command.value.description).toBe(
      'Removed caption dictionary rule "word3 word4"',
    );
    expect(applied(plan, command).captions.replace).toEqual([]);
  });

  it('reports an unknown rule with the rules that exist', () => {
    const result = clearCaptionReplace(richPlan(), { from: 'nope' });
    expect(result.ok ? [] : result.error).toEqual([
      expect.objectContaining({
        code: 'ITEM_NOT_FOUND',
        path: 'captions.replace',
        hint: 'Use one of: word3 word4.',
      }),
    ]);
  });
});
