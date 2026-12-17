import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { visualStepIssues } from './visual-step-issues.js';

/** 30 words, 500 ms apart and 400 ms long. */
const WORDS: TranscriptWord[] = Array.from({ length: 30 }, (_, i) => ({
  i,
  text: `w${String(i)}`,
  range: { startMs: i * 500, endMs: i * 500 + 400 },
  confidence: 0.98,
  filler: false,
}));
const ANALYSIS = {
  media: { durationMs: 15_000 },
  transcript: { words: WORDS },
} as unknown as Analysis;

const reveal = (atWord: number) => ({ atWord, do: 'reveal' });

function plan(steps: unknown, cuts: unknown[] = []): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    cuts,
    style: { id: 'mural', slots: {} },
    visuals: [
      {
        id: 'v1',
        template: 'counter',
        anchor: { startWord: 4, endWord: 20 },
        layout: 'full-screen',
        data: { to: 100, actions: steps },
      },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const cut = { id: 'c', range: { startMs: 4900, endMs: 6100 }, reason: 'manual' };
const run = (steps: unknown, cuts: unknown[] = []) => visualStepIssues(plan(steps, cuts), ANALYSIS);

describe('visualStepIssues', () => {
  it('has no issues without steps, or with steps on shown words well apart', () => {
    expect(run(undefined)).toEqual([]);
    expect(run([reveal(5), reveal(8), reveal(14)])).toEqual([]);
  });

  it('ignores malformed steps (the slot check reports those)', () => {
    expect(run([{ atWord: 'x' }])).toEqual([]);
    expect(run('nope')).toEqual([]);
  });

  it('ACTION_WORD_CUT names the word the step fires on instead', () => {
    const found = run([reveal(5), reveal(10)], [cut]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      severity: 'warning',
      code: 'ACTION_WORD_CUT',
      path: 'visuals[0].data.actions[1]',
    });
    expect(found[0]?.message).toContain('word 10');
    expect(found[0]?.message).toContain('word 13 ("w13")');
  });

  it('ACTION_WORD_CUT says the step never fires when no later word is shown', () => {
    const [found] = run([reveal(29)], [{ ...cut, range: { startMs: 14_000, endMs: 15_000 } }]);
    expect(found?.code).toBe('ACTION_WORD_CUT');
    expect(found?.message).toContain('never fires');
  });

  it('ACTION_WORD_CUT never looks past the anchor: a cut at its end means it never fires', () => {
    // Words 18-20 (the anchor's last words) are cut; word 21 is shown but outside the anchor.
    const end = { ...cut, range: { startMs: 8900, endMs: 10_400 } };
    const [found] = run([reveal(19)], [end]);
    expect(found?.code).toBe('ACTION_WORD_CUT');
    expect(found?.message).toContain('never fires');
    expect(found?.message).not.toContain('word 21');
  });

  it('ACTIONS_TOO_CLOSE when two steps fire under 250 ms apart in the output', () => {
    // Words 10 and 11 are cut, so both steps land on the same shown word (0 ms apart).
    const found = run([reveal(10), reveal(11)], [cut]);
    const close = found.find((i) => i.code === 'ACTIONS_TOO_CLOSE');
    expect(close).toMatchObject({ severity: 'warning', path: 'visuals[0].data.actions[1]' });
    expect(close?.message).toContain('Actions 0 and 1');
  });

  it('does not flag steps on the same word as too close', () => {
    expect(run([reveal(6), reveal(6)])).toEqual([]);
  });
});
