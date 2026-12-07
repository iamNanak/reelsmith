import { describe, expect, it } from 'vitest';
import {
  currentPlanId,
  historyLines,
  recordRevision,
  stepBack,
  stepForward,
} from './revision-log.js';

const revise = (from: string, to: string) => ({
  fromPlanId: from,
  toPlanId: to,
  description: `to ${to}`,
});

describe('revision log', () => {
  it('starts from the revised plan and moves the cursor to the new one', () => {
    const log = recordRevision(undefined, revise('pl-a', 'pl-b'));
    expect(log.entries.map((e) => e.planId)).toEqual(['pl-a', 'pl-b']);
    expect(currentPlanId(log)).toBe('pl-b');
  });

  it('undo and redo move the cursor and say what they undid', () => {
    const log = recordRevision(recordRevision(undefined, revise('a', 'b')), revise('b', 'c'));
    const back = stepBack(log);
    expect(back.ok && [back.value.to.planId, back.value.description]).toEqual(['b', 'to c']);
    const again = back.ok ? stepBack(back.value.log) : back;
    expect(again.ok && currentPlanId(again.value.log)).toBe('a');
    const none = again.ok ? stepBack(again.value.log) : again;
    expect(!none.ok && none.error.code).toBe('NOTHING_TO_UNDO');
    const forward = again.ok ? stepForward(again.value.log) : again;
    expect(forward.ok && forward.value.to.planId).toBe('b');
    expect(stepForward(log)).toMatchObject({ ok: false, error: { code: 'NOTHING_TO_REDO' } });
  });

  it('a revise after an undo drops the undone plans', () => {
    const log = recordRevision(recordRevision(undefined, revise('a', 'b')), revise('b', 'c'));
    const back = stepBack(log);
    if (!back.ok) throw new Error('undo failed');
    const branched = recordRevision(back.value.log, revise('b', 'd'));
    expect(branched.entries.map((e) => e.planId)).toEqual(['a', 'b', 'd']);
  });

  it('revising a plan that is not current starts a new history', () => {
    const log = recordRevision(undefined, revise('a', 'b'));
    const fresh = recordRevision(log, revise('x', 'y'));
    expect(fresh.entries.map((e) => e.planId)).toEqual(['x', 'y']);
  });

  it('marks the current and the undone entries', () => {
    const log = recordRevision(undefined, revise('a', 'b'));
    const back = stepBack(log);
    if (!back.ok) throw new Error('undo failed');
    expect(historyLines(back.value.log)).toEqual([
      '  0. Plan as saved by plan_edit (a)  ← current',
      '  1. to b (b)  (undone)',
    ]);
  });
});
