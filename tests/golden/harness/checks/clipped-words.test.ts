import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnalysisSchema, EditPlanSchema, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { checkNoClippedWords, findClippedWords } from './clipped-words.js';

const examples = join(import.meta.dirname, '../../../../docs/examples');
const analysis = AnalysisSchema.parse(
  JSON.parse(readFileSync(join(examples, 'billboard-analysis.json'), 'utf8')),
);
const plan = EditPlanSchema.parse(
  JSON.parse(readFileSync(join(examples, 'billboard-plan.json'), 'utf8')),
);

function withCuts(cuts: EditPlan['cuts']): EditPlan {
  return { ...plan, cuts };
}

describe('no clipped words', () => {
  it('passes the example plan, whose cuts leave 150 ms around kept words', () => {
    expect(checkNoClippedWords(plan, analysis)).toMatchObject({
      status: 'pass',
      metrics: { clipped: 0 },
    });
  });

  it('flags the word before a cut that starts 50 ms after it ends', () => {
    // "store." ends at 2750; the cut starts at 2800.
    const tight = withCuts([{ id: 'c1', range: { startMs: 2800, endMs: 3450 }, reason: 'filler' }]);

    expect(findClippedWords(tight, analysis)).toEqual([{ i: 7, text: 'store.', gapMs: 50 }]);
  });

  it('flags the word after a cut that ends 20 ms before it starts', () => {
    // "your" starts at 3600; the cut ends at 3580.
    const tight = withCuts([{ id: 'c1', range: { startMs: 2900, endMs: 3580 }, reason: 'filler' }]);

    const result = checkNoClippedWords(tight, analysis);

    expect(result.status).toBe('fail');
    expect(result.detail).toContain('"your" (word 9, 20 ms)');
  });

  it('does not treat the clip start or end as a cut', () => {
    // "Nobody" starts 400 ms in and "you." ends 300 ms before the end; no cuts at all.
    expect(findClippedWords(withCuts([]), analysis)).toEqual([]);
  });

  it('treats a trim to the end as a cut edge', () => {
    // "you." ends at 8700; trimming from 8750 leaves only 50 ms.
    const trimmed = withCuts([
      { id: 'trim', range: { startMs: 8750, endMs: 9000 }, reason: 'manual' },
    ]);

    expect(findClippedWords(trimmed, analysis)).toEqual([{ i: 19, text: 'you.', gapMs: 50 }]);
  });
});
