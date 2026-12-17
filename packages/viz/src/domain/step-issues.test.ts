import { describe, expect, it } from 'vitest';
import { stepIssues } from './step-issues.js';
import type { Step } from './steps-slot.js';

const anchor = { startWord: 40, endWord: 52 };
const reveal = (atWord: number, over: Partial<Step> = {}): Step => ({
  atWord,
  do: 'reveal',
  ...over,
});

describe('stepIssues', () => {
  it('has no issues without steps, or with steps inside the anchor', () => {
    expect(stepIssues(undefined, anchor, undefined)).toEqual([]);
    expect(stepIssues([reveal(40), reveal(46), reveal(52)], anchor, undefined)).toEqual([]);
  });

  it('STEP_OUTSIDE_ANCHOR before the start and after the end', () => {
    const found = stepIssues([reveal(39), reveal(45), reveal(57)], anchor, undefined);
    expect(found.map((i) => [i.code, i.severity, i.path])).toEqual([
      ['STEP_OUTSIDE_ANCHOR', 'error', 'data.steps.0'],
      ['STEP_OUTSIDE_ANCHOR', 'error', 'data.steps.2'],
    ]);
    expect(found[1]?.message).toContain("Step 2 is on word 57, outside this visual's words 40-52");
    expect(found[1]?.hint).toContain('widen the anchor');
  });

  it('STEPS_OUT_OF_ORDER when a step is earlier than the one before; equal is fine', () => {
    expect(stepIssues([reveal(45), reveal(45)], anchor, undefined)).toEqual([]);
    const [found] = stepIssues([reveal(48), reveal(44)], anchor, undefined);
    expect(found?.code).toBe('STEPS_OUT_OF_ORDER');
    expect(found?.path).toBe('data.steps.1');
  });

  it('STEP_TARGET_UNKNOWN only when targets are given', () => {
    const steps = [reveal(41, { target: 'bar-9' })];
    expect(stepIssues(steps, anchor, undefined)).toEqual([]);
    expect(stepIssues(steps, anchor, ['bar-1'])).toMatchObject([
      { code: 'STEP_TARGET_UNKNOWN', severity: 'error', path: 'data.steps.0' },
    ]);
    expect(stepIssues(steps, anchor, ['bar-9'])).toEqual([]);
  });
});
