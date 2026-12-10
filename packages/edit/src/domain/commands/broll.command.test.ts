import type { EditPlan, PlanIssue, Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { barePlan, brollPlan } from '../../../test/fixtures/plans.js';
import type { EditCommand } from '../edit-command.js';
import { addBroll, removeBroll, updateBroll } from './broll.command.js';

function applied(plan: EditPlan, prepared: Result<EditCommand, PlanIssue[]>): EditPlan {
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.error));
  const result = prepared.value.apply(plan);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

const item = {
  id: 'pic-9',
  path: '/pics/z.jpg',
  anchor: { startWord: 8, endWord: 9 },
  layout: 'card' as const,
};

describe('broll commands', () => {
  it('addBroll then undo is deep-equal; removing the last item removes the broll key', () => {
    const plan = barePlan();
    const add = addBroll(plan, { broll: item });
    expect(add.ok && add.value.description).toBe('Added B-roll pic-9 (card)');
    const withItem = applied(plan, add);
    expect(withItem.broll).toEqual([item]);
    if (!add.ok) throw new Error('add failed');
    const undone = add.value.undo(withItem);
    expect(undone.ok && undone.value).toEqual(plan);
    const removed = applied(withItem, removeBroll(withItem, { id: 'pic-9' }));
    expect('broll' in removed).toBe(false);
  });

  it('removeBroll keeps the other items', () => {
    const plan = brollPlan();
    expect(applied(plan, removeBroll(plan, { id: 'pic-1' })).broll?.map((b) => b.id)).toEqual([
      'pic-2',
    ]);
  });

  it('updateBroll unknown id → itemNotFound hint lists ids; same values → NO_CHANGE', () => {
    const plan = brollPlan();
    const missing = updateBroll(plan, { id: 'nope', changes: { layout: 'fit' } });
    expect(!missing.ok && missing.error[0]?.code).toBe('ITEM_NOT_FOUND');
    expect(!missing.ok && missing.error[0]?.hint).toContain('pic-1, pic-2');
    const same = updateBroll(plan, { id: 'pic-1', changes: { layout: 'full' } });
    expect(!same.ok && same.error[0]?.code).toBe('NO_CHANGE');
  });

  it('updateBroll changes fields and an undefined value clears an optional one', () => {
    const plan = applied(
      brollPlan(),
      updateBroll(brollPlan(), { id: 'pic-1', changes: { layout: 'fit', position: 'upper' } }),
    );
    expect(plan.broll?.[0]).toMatchObject({ layout: 'fit', position: 'upper' });
    const cleared = applied(
      plan,
      updateBroll(plan, { id: 'pic-1', changes: { position: undefined } }),
    );
    expect(cleared.broll?.[0] && 'position' in cleared.broll[0]).toBe(false);
  });

  it('updateBroll sets trimStartMs and keeps it when other fields change', () => {
    const trimmed = applied(
      brollPlan(),
      updateBroll(brollPlan(), { id: 'pic-1', changes: { trimStartMs: 1500 } }),
    );
    expect(trimmed.broll?.[0]?.trimStartMs).toBe(1500);
    const moved = applied(
      trimmed,
      updateBroll(trimmed, { id: 'pic-1', changes: { layout: 'fit' } }),
    );
    expect(moved.broll?.[0]).toMatchObject({ layout: 'fit', trimStartMs: 1500 });
  });
});
