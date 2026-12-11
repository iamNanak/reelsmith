import type { EditPlan, PlanIssue, Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { barePlan } from '../../../test/fixtures/plans.js';
import type { EditCommand } from '../edit-command.js';
import { addStage, removeStage } from './stage.command.js';

function applied(plan: EditPlan, prepared: Result<EditCommand, PlanIssue[]>): EditPlan {
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.error));
  const result = prepared.value.apply(plan);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

const stage = {
  id: 'stage-b3',
  anchor: { startWord: 2, endWord: 4 },
  speaker: { position: 'right' as const, scale: 0.45 },
};

describe('stage commands', () => {
  it('addStage then undo is deep-equal; removing the last stage removes the stages key', () => {
    const plan = barePlan();
    const add = addStage(plan, { stage });
    expect(add.ok && add.value.description).toBe('Added stage stage-b3');
    const withStage = applied(plan, add);
    expect(withStage.stages).toEqual([stage]);
    if (!add.ok) throw new Error('add failed');
    const undone = add.value.undo(withStage);
    expect(undone.ok && undone.value).toEqual(plan);
    const removed = applied(withStage, removeStage(withStage, { id: 'stage-b3' }));
    expect('stages' in removed).toBe(false);
  });

  it('removeStage of an unknown id is ITEM_NOT_FOUND', () => {
    const missing = removeStage(barePlan(), { id: 'nope' });
    expect(!missing.ok && missing.error[0]?.code).toBe('ITEM_NOT_FOUND');
  });
});
