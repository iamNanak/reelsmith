import type { PlanIssue } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { formatIssues, sortIssues } from './format-issues.js';

function issue(over: Partial<PlanIssue>): PlanIssue {
  return { severity: 'error', code: 'X', path: 'a', message: 'm', ...over };
}

describe('sortIssues', () => {
  it('puts errors first, then sorts by path and code', () => {
    const sorted = sortIssues([
      issue({ severity: 'warning', path: 'a' }),
      issue({ path: 'cuts[1]', code: 'B' }),
      issue({ path: 'cuts[0]', code: 'Z' }),
      issue({ path: 'cuts[0]', code: 'A' }),
    ]);
    expect(sorted.map((i) => `${i.severity}:${i.path}:${i.code}`)).toEqual([
      'error:cuts[0]:A',
      'error:cuts[0]:Z',
      'error:cuts[1]:B',
      'warning:a:X',
    ]);
  });
});

describe('formatIssues', () => {
  it('uses the exact line format with hints indented', () => {
    const text = formatIssues([
      issue({
        severity: 'warning',
        code: 'PERSON_MASK_UNAVAILABLE',
        path: '',
        message: 'No person mask.',
      }),
      issue({
        code: 'CUT_SPLITS_WORD',
        path: 'cuts[0].range.startMs',
        message: 'The cut starts inside "tells".',
        hint: 'Start the cut at 1050 or later.',
      }),
    ]);
    expect(text).toBe(
      [
        '1 error, 1 warning.',
        'ERROR CUT_SPLITS_WORD at cuts[0].range.startMs: The cut starts inside "tells".',
        '  hint: Start the cut at 1050 or later.',
        'WARNING PERSON_MASK_UNAVAILABLE at (whole plan): No person mask.',
      ].join('\n'),
    );
  });

  it('shows at most 20 and counts the rest', () => {
    const many = Array.from({ length: 23 }, (_, i) =>
      issue({ path: `cuts[${String(i).padStart(2, '0')}]` }),
    );
    const lines = formatIssues(many).split('\n');
    expect(lines[0]).toBe('23 errors, 0 warnings.');
    expect(lines).toHaveLength(22);
    expect(lines.at(-1)).toBe('…and 3 more');
  });

  it('says so when there is nothing to report', () => {
    expect(formatIssues([])).toBe('No problems found.');
  });
});
