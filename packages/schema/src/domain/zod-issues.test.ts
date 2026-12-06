import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { EditPlanSchema } from './edit-plan.js';
import { issuesFromZod } from './zod-issues.js';

function zodErrorFor(input: unknown): z.ZodError {
  const parsed = EditPlanSchema.safeParse(input, { reportInput: true });
  if (parsed.success) {
    throw new Error('expected a parse failure');
  }
  return parsed.error;
}

describe('issuesFromZod', () => {
  it('turns each unknown key into its own UNKNOWN_KEY issue', () => {
    const issues = issuesFromZod(zodErrorFor({ version: 1, caption: {}, cutz: [] }));
    const unknown = issues.filter((issue) => issue.code === 'UNKNOWN_KEY');

    expect(unknown.map((issue) => issue.path)).toEqual(['caption', 'cutz']);
    expect(unknown[0]).toMatchObject({
      severity: 'error',
      message: 'Unknown key "caption"',
      hint: 'Did you mean "captions"?',
    });
    expect(unknown[1]?.hint).toBe('Did you mean "cuts"?');
  });

  it('says unknown keys are not allowed when nothing is close', () => {
    const issues = issuesFromZod(zodErrorFor({ banana: 1 }));
    const unknown = issues.find((issue) => issue.code === 'UNKNOWN_KEY');

    expect(unknown?.hint).toMatch(/not allowed/);
  });

  it('upper-cases other zod codes and keeps the message and path', () => {
    const error = z.object({ a: z.object({ b: z.number() }) }).safeParse({ a: { b: 'x' } }).error;
    if (error === undefined) {
      throw new Error('expected a parse failure');
    }

    expect(issuesFromZod(error)).toEqual([
      {
        severity: 'error',
        code: 'INVALID_TYPE',
        path: 'a.b',
        message: error.issues[0]?.message,
      },
    ]);
  });

  it('reports a missing required key as MISSING_KEY with the expected type', () => {
    const issues = issuesFromZod(zodErrorFor({ version: 1 }));

    expect(issues.find((issue) => issue.path === 'style')).toEqual({
      severity: 'error',
      code: 'MISSING_KEY',
      path: 'style',
      message: 'Missing required key "style"',
      hint: 'Add "style" (expected object).',
    });
  });

  it('pairs a typo with the required key missing beside it', () => {
    const issues = issuesFromZod(zodErrorFor({ version: 1, stlye: {} }));
    const unknown = issues.find((issue) => issue.code === 'UNKNOWN_KEY');

    expect(unknown?.hint).toBe('Did you mean "style"? It is required and missing.');
  });

  it('keeps INVALID_TYPE when zod did not report the input', () => {
    const error = z.object({ a: z.string() }).safeParse({}).error;
    if (error === undefined) {
      throw new Error('expected a parse failure');
    }

    expect(issuesFromZod(error)[0]?.code).toBe('INVALID_TYPE');
  });

  it('lists the allowed values for a missing enum key', () => {
    const cuts = [{ id: 'c1', range: { startMs: 1, endMs: 2 } }];
    const issue = issuesFromZod(zodErrorFor({ cuts })).find((i) => i.path === 'cuts[0].reason');

    expect(issue?.hint).toBe(
      'Add "reason" (expected one of "dead-air", "filler", "retake", "manual").',
    );
  });
});
