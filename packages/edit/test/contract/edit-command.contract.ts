import { parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { EditCommand, EditStep } from '../../src/index.js';
import { deepFreeze } from '../fixtures/plans.js';

export interface EditCommandSubject {
  /** A valid plan the step can change. */
  readonly plan: () => EditPlan;
  /** Prepares the command under test against a plan. */
  readonly step: EditStep;
}

/** Every id-carrying item in a plan (mirrors the schema's DUPLICATE_ID rule). */
function allIds(plan: EditPlan): string[] {
  return [
    ...plan.cuts.map((cut) => cut.id),
    ...(plan.audio.music === undefined ? [] : [plan.audio.music.id]),
    ...(plan.audio.sfx ?? []).map((sfx) => sfx.id),
    ...(plan.visuals ?? []).map((visual) => visual.id),
    ...(plan.camera?.moves ?? []).map((move) => move.id),
    ...(plan.broll ?? []).map((item) => item.id),
  ];
}

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) {
    throw new Error(`Expected ok, got ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

interface Prepared {
  readonly original: EditPlan;
  readonly frozen: EditPlan;
  readonly command: EditCommand;
}

function prepare(subject: EditCommandSubject): Prepared {
  const original = subject.plan();
  const frozen = deepFreeze(subject.plan());
  return { original, frozen, command: unwrap(subject.step(frozen)) };
}

/** The rules a history relies on: redo is a second apply, and undo checks its input. */
function historyRules(subject: EditCommandSubject): void {
  it('redo (apply after undo) gives the same plan as the first apply', () => {
    const { frozen, command } = prepare(subject);
    const applied = unwrap(command.apply(frozen));
    const undone = unwrap(command.undo(applied));
    expect(unwrap(command.apply(undone))).toStrictEqual(applied);
  });

  it('refuses to undo on a plan it was not applied to, with PLAN_CHANGED', () => {
    const { frozen, command } = prepare(subject);
    const result = command.undo(frozen);
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.error.map((issue) => issue.code)).toContain('PLAN_CHANGED');
  });
}

/** The contract every edit command must pass. Add a case for each new command. */
export function editCommandContract(name: string, subject: EditCommandSubject): void {
  describe(`EditCommand contract: ${name}`, () => {
    it('has a plain-word description', () => {
      expect(prepare(subject).command.description.trim()).not.toBe('');
    });

    it('apply changes the plan and returns a valid, normalised plan', () => {
      const { original, frozen, command } = prepare(subject);
      const applied = unwrap(command.apply(frozen));
      expect(applied).not.toEqual(original);
      expect(unwrap(parseEditPlan(applied))).toStrictEqual(applied);
    });

    it('apply then undo returns a plan deep-equal to the original', () => {
      const { original, frozen, command } = prepare(subject);
      const applied = deepFreeze(unwrap(command.apply(frozen)));
      expect(unwrap(command.undo(applied))).toStrictEqual(original);
    });

    it('is pure: preparing, applying and undoing never touch the input plan', () => {
      const { original, frozen, command } = prepare(subject);
      const applied = unwrap(command.apply(frozen));
      const snapshot = structuredClone(applied);
      command.undo(applied);
      expect(frozen).toStrictEqual(original);
      expect(applied).toStrictEqual(snapshot);
    });

    it('keeps every id unique', () => {
      const { frozen, command } = prepare(subject);
      const ids = allIds(unwrap(command.apply(frozen)));
      expect(new Set(ids).size).toBe(ids.length);
    });

    historyRules(subject);
  });
}
