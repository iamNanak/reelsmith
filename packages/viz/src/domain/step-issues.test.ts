import { describe, expect, it } from 'vitest';
import { stepIssues } from './step-issues.js';
import type { VisualAction } from './steps-slot.js';

const anchor = { startWord: 40, endWord: 52 };
const reveal = (atWord: number, over: Partial<VisualAction> = {}): VisualAction => ({
  atWord,
  do: 'reveal',
  ...over,
});

describe('stepIssues', () => {
  it('has no issues without steps, or with steps inside the anchor', () => {
    expect(stepIssues(undefined, anchor, undefined)).toEqual([]);
    expect(stepIssues([reveal(40), reveal(46), reveal(52)], anchor, undefined)).toEqual([]);
  });

  it('ACTION_OUTSIDE_ANCHOR before the start and after the end', () => {
    const found = stepIssues([reveal(39), reveal(45), reveal(57)], anchor, undefined);
    expect(found.map((i) => [i.code, i.severity, i.path])).toEqual([
      ['ACTION_OUTSIDE_ANCHOR', 'error', 'data.actions.0'],
      ['ACTION_OUTSIDE_ANCHOR', 'error', 'data.actions.2'],
    ]);
    expect(found[1]?.message).toContain(
      "Action 2 is on word 57, outside this visual's words 40-52",
    );
    expect(found[1]?.hint).toContain('widen the anchor');
  });

  it('ACTIONS_OUT_OF_ORDER when a step is earlier than the one before; equal is fine', () => {
    expect(stepIssues([reveal(45), reveal(45)], anchor, undefined)).toEqual([]);
    const [found] = stepIssues([reveal(48), reveal(44)], anchor, undefined);
    expect(found?.code).toBe('ACTIONS_OUT_OF_ORDER');
    expect(found?.path).toBe('data.actions.1');
  });

  it('ACTION_TARGET_UNKNOWN only when targets are given', () => {
    const steps = [reveal(41, { target: 'bar-9' })];
    expect(stepIssues(steps, anchor, undefined)).toEqual([]);
    expect(stepIssues(steps, anchor, ['bar-1'])).toMatchObject([
      { code: 'ACTION_TARGET_UNKNOWN', severity: 'error', path: 'data.actions.0' },
    ]);
    expect(stepIssues(steps, anchor, ['bar-9'])).toEqual([]);
  });

  it('ACTION_TARGET_MISSING for a reveal, focus, win or lose without a target, when targets are given', () => {
    const steps: VisualAction[] = [
      reveal(41),
      { atWord: 42, do: 'focus' },
      { atWord: 43, do: 'win' },
      { atWord: 44, do: 'lose' },
      { atWord: 45, do: 'pill', text: 'x' },
      { atWord: 46, do: 'title', text: 'y' },
    ];
    expect(stepIssues(steps, anchor, undefined)).toEqual([]);
    const found = stepIssues(steps, anchor, ['left', 'right']);
    expect(found.map((i) => [i.code, i.severity, i.path])).toEqual([
      ['ACTION_TARGET_MISSING', 'error', 'data.actions.0'],
      ['ACTION_TARGET_MISSING', 'error', 'data.actions.1'],
      ['ACTION_TARGET_MISSING', 'error', 'data.actions.2'],
      ['ACTION_TARGET_MISSING', 'error', 'data.actions.3'],
    ]);
    expect(found[1]?.message).toBe('Action 1 ("focus") needs a target.');
    expect(found[1]?.hint).toBe('Use one of: left, right.');
  });
});
