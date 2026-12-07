import { describe, expect, it } from 'vitest';
import { analysis, barePlan, richPlan } from '../../test/fixtures/plans.js';
import { clearMusic } from '../domain/commands/audio.command.js';
import { addCut, removeCut } from '../domain/commands/cut.command.js';
import { clearGrade } from '../domain/commands/look.command.js';
import { buildComposite } from '../domain/composite-command.js';
import type { EditCommand } from '../domain/edit-command.js';
import { EditHistory } from './edit-history.js';

function command(prepared: ReturnType<typeof removeCut>): EditCommand {
  if (!prepared.ok) {
    throw new Error(JSON.stringify(prepared.error));
  }
  return prepared.value;
}

describe('EditHistory', () => {
  it('applies, undoes and redoes, keeping a list of entries', () => {
    const original = richPlan();
    const history = new EditHistory(original);
    history.apply(command(removeCut(history.plan, { id: 'cut-um' })));
    history.apply(command(clearMusic(history.plan)));
    const afterBoth = history.plan;

    expect(history.undo().ok).toBe(true);
    expect(history.entries()).toEqual([
      { description: 'Removed cut cut-um', undone: false },
      { description: 'Removed music', undone: true },
    ]);
    expect(history.undo().ok).toBe(true);
    expect(history.plan).toStrictEqual(original);
    expect(history.canUndo).toBe(false);

    history.redo();
    const redone = history.redo();
    expect(redone.ok && redone.value.description).toBe('Removed music');
    expect(history.plan).toStrictEqual(afterBoth);
    expect(history.canRedo).toBe(false);
  });

  it('clears the redo stack on a new edit', () => {
    const history = new EditHistory(richPlan());
    history.apply(command(removeCut(history.plan, { id: 'cut-um' })));
    history.undo();
    history.apply(command(clearGrade(history.plan)));
    expect(history.canRedo).toBe(false);
    expect(history.entries().map((entry) => entry.description)).toEqual(['Removed grade']);
  });

  it('reports NOTHING_TO_UNDO and NOTHING_TO_REDO', () => {
    const history = new EditHistory(richPlan());
    const undo = history.undo();
    const redo = history.redo();
    expect(undo.ok ? undefined : undo.error[0]?.code).toBe('NOTHING_TO_UNDO');
    expect(redo.ok ? undefined : redo.error[0]?.code).toBe('NOTHING_TO_REDO');
  });

  it('leaves the plan and history unchanged when an edit fails', () => {
    const history = new EditHistory(richPlan());
    const before = history.plan;
    const stale = command(removeCut(richPlan(), { id: 'cut-um' }));
    history.apply(command(removeCut(history.plan, { id: 'cut-um' })));
    const result = history.apply(stale);
    expect(result.ok ? undefined : result.error[0]?.code).toBe('PLAN_CHANGED');
    expect(history.entries()).toHaveLength(1);
    history.undo();
    expect(history.plan).toStrictEqual(before);
  });

  it('undoes a composite edit as one step', () => {
    const original = richPlan();
    const history = new EditHistory(original);
    const composite = buildComposite(history.plan, {
      description: 'Removed the dead air and the music',
      steps: [(p) => removeCut(p, { id: 'cut-pause' }), (p) => clearMusic(p)],
    });
    history.apply(command(composite));
    expect(history.entries()).toHaveLength(1);
    history.undo();
    expect(history.plan).toStrictEqual(original);
  });

  describe('with an analysis', () => {
    it('rejects an edit the analysis check finds an error in', () => {
      const history = new EditHistory(barePlan(), { analysis: analysis() });
      const cut = { id: 'cut-x', range: { startMs: 500, endMs: 900 }, reason: 'manual' as const };
      const result = history.apply(command(addCut(history.plan, { cut })));
      expect(result.ok ? [] : result.error.map((issue) => issue.code)).toContain('CUT_SPLITS_WORD');
      expect(history.canUndo).toBe(false);
      expect(history.plan.cuts).toEqual([]);
    });

    it('accepts an edit with warnings and returns them', () => {
      const history = new EditHistory(barePlan(), { analysis: analysis() });
      const cut = { id: 'cut-x', range: { startMs: 8030, endMs: 9000 }, reason: 'manual' as const };
      const result = history.apply(command(addCut(history.plan, { cut })));
      expect(result.ok).toBe(true);
      const issues = result.ok ? result.value.issues : [];
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.every((issue) => issue.severity === 'warning')).toBe(true);
    });
  });
});
