import { describe, expect, it } from 'vitest';
import { richPlan } from '../../test/fixtures/plans.js';
import { clearMusic } from './commands/audio.command.js';
import { removeCut } from './commands/cut.command.js';
import { buildComposite } from './composite-command.js';

describe('buildComposite', () => {
  it('joins the step descriptions by default', () => {
    const result = buildComposite(richPlan(), {
      steps: [(p) => removeCut(p, { id: 'cut-um' }), (p) => clearMusic(p)],
    });
    expect(result.ok && result.value.description).toBe('Removed cut cut-um; Removed music');
  });

  it('says which step failed', () => {
    const result = buildComposite(richPlan(), {
      steps: [(p) => removeCut(p, { id: 'cut-um' }), (p) => removeCut(p, { id: 'cut-um' })],
    });
    expect(result.ok ? undefined : result.error[0]).toMatchObject({ code: 'ITEM_NOT_FOUND' });
    expect(result.ok ? '' : result.error[0]?.message).toMatch(/^Step 2: /);
  });

  it('refuses an edit with no steps', () => {
    const result = buildComposite(richPlan(), { steps: [] });
    expect(result.ok ? [] : result.error.map((issue) => issue.code)).toEqual(['EMPTY_EDIT']);
  });

  it('undoes all steps as one', () => {
    const plan = richPlan();
    const result = buildComposite(plan, {
      steps: [(p) => removeCut(p, { id: 'cut-um' }), (p) => removeCut(p, { id: 'cut-pause' })],
    });
    if (!result.ok) {
      throw new Error('expected ok');
    }
    const applied = result.value.apply(plan);
    expect(applied.ok && applied.value.cuts).toEqual([]);
    const undone = applied.ok ? result.value.undo(applied.value) : applied;
    expect(undone.ok && undone.value).toStrictEqual(plan);
  });
});
