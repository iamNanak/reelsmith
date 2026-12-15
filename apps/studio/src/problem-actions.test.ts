import type { PlanIssue } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { parseBottomY, problemActions } from './problem-actions.js';

const issue = (code: string, hint?: string): PlanIssue => ({
  severity: 'warning',
  code,
  path: 'captions.enabled',
  message: 'Source has captions.',
  ...(hint === undefined ? {} : { hint }),
});

const HINT =
  'Turn captions off: revise set_captions_enabled {enabled:false}. Or move them to the top: set_caption_tweaks {tweaks:{bottomY: 312}}.';

describe('parseBottomY', () => {
  it('reads the integer after bottomY:', () => {
    expect(parseBottomY(HINT)).toBe(312);
  });
  it('is undefined without bottomY or without a hint', () => {
    expect(parseBottomY('Turn captions off.')).toBeUndefined();
    expect(parseBottomY(undefined)).toBeUndefined();
  });
  it('ignores malformed values', () => {
    expect(parseBottomY('bottomY: abc')).toBeUndefined();
    expect(parseBottomY('bottomY: -5')).toBeUndefined();
    expect(parseBottomY('bottomY: 3.5')).toBeUndefined();
    expect(parseBottomY('bottomY: ')).toBeUndefined();
  });
});

describe('problemActions', () => {
  it('offers both fixes when the hint has bottomY', () => {
    const actions = problemActions(issue('SOURCE_HAS_CAPTIONS', HINT));
    expect(actions.map((a) => a.label)).toEqual(['Turn captions off', 'Move captions to top']);
    expect(actions[0]?.edit.commands).toEqual([{ op: 'set_captions_enabled', enabled: false }]);
    expect(actions[1]?.edit.commands).toEqual([
      { op: 'set_caption_tweaks', tweaks: { bottomY: 312 } },
    ]);
  });
  it('offers only "Turn captions off" without bottomY', () => {
    const labels = problemActions(issue('SOURCE_HAS_CAPTIONS', 'Turn captions off.')).map(
      (a) => a.label,
    );
    expect(labels).toEqual(['Turn captions off']);
    expect(problemActions(issue('SOURCE_HAS_CAPTIONS'))).toHaveLength(1);
  });
  it('offers nothing for other codes', () => {
    expect(problemActions(issue('SOMETHING_ELSE', HINT))).toEqual([]);
  });
});
