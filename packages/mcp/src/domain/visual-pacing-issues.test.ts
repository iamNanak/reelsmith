import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { visualPacingIssues } from './visual-pacing-issues.js';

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

const visual = (
  id: string,
  [startWord, endWord]: readonly [number, number],
  over: Record<string, unknown> = {},
) => ({
  id,
  template: 'counter',
  anchor: { startWord, endWord },
  layout: 'full-screen',
  data: { to: 100 },
  ...over,
});

function plan(visuals: readonly unknown[], slots: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    style: { id: 'mural', slots },
    visuals,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const run = (visuals: readonly unknown[]) => visualPacingIssues(plan(visuals), ANALYSIS);

describe('visualPacingIssues', () => {
  it('passes different visuals that each stay long enough to read', () => {
    expect(
      run([
        visual('a', [2, 5]),
        visual('b', [10, 13], { template: 'bar-chart', data: { bars: [] } }),
        visual('c', [20, 23], { data: { to: 7 } }),
      ]),
    ).toEqual([]);
  });

  it('VISUAL_REPEAT when two visuals in a row use the same template', () => {
    const [found] = run([visual('b', [8, 11], { data: { to: 7 } }), visual('a', [2, 5])]);
    expect(found?.code).toBe('VISUAL_REPEAT');
    expect(found?.path).toBe('visuals[0]');
    expect(found?.message).toContain('"a" and "b"');
  });

  it('no VISUAL_REPEAT when the speaker shows 2 s or a featured cue lands between them', () => {
    expect(run([visual('a', [2, 5]), visual('b', [10, 13], { data: { to: 7 } })])).toEqual([]);
    const close = [visual('a', [2, 5]), visual('b', [8, 11], { data: { to: 7 } })];
    const cue = { featured: [{ id: 'f-1', anchor: { startWord: 7, endWord: 7 } }] };
    expect(visualPacingIssues(plan(close, cue), ANALYSIS)).toEqual([]);
  });

  it('VISUAL_DUPLICATE when the same visual is shown twice, even apart', () => {
    const issues = run([
      visual('a', [2, 5]),
      visual('m', [10, 13], { template: 'map', data: { place: 'x' } }),
      visual('c', [20, 23], { data: { to: 100 } }),
    ]);
    expect(issues.map((i) => i.code)).toEqual(['VISUAL_DUPLICATE']);
    expect(issues[0]?.path).toBe('visuals[2]');
  });

  it('VISUAL_TOO_SHORT when a visual is on screen under 600 ms', () => {
    const [found] = run([visual('a', [2, 2])]);
    expect(found?.code).toBe('VISUAL_TOO_SHORT');
    expect(found?.message).toContain('400 ms');
    expect(found?.path).toBe('visuals[0].anchor');
  });

  it('leaves a short split visual to SPLIT_TOO_SHORT', () => {
    expect(run([visual('a', [2, 2], { layout: 'split' })])).toEqual([]);
  });
});
