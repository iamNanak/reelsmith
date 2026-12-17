import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { countdownIssues } from './countdown-issues.js';

/** 30 words, 300 ms apart and 260 ms long. */
const WORDS: TranscriptWord[] = Array.from({ length: 30 }, (_, i) => ({
  i,
  text: `w${String(i)}`,
  range: { startMs: i * 300, endMs: i * 300 + 260 },
  confidence: 0.98,
  filler: false,
}));
const ANALYSIS = {
  media: { durationMs: 10_000 },
  transcript: { words: WORDS },
} as unknown as Analysis;

function plan(data: unknown, endWord: number, template = 'countdown'): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    cuts: [],
    style: { id: 'mural', slots: {} },
    visuals: [
      {
        id: 'v1',
        template,
        anchor: { startWord: 2, endWord },
        layout: 'full-screen',
        data,
      },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

describe('countdownIssues', () => {
  it('warns when 10 seconds are squeezed into about a second of words', () => {
    const issues = countdownIssues(plan({ from: 10 }, 5), ANALYSIS);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      severity: 'warning',
      code: 'COUNTDOWN_COMPRESSED',
      path: 'visuals[0].data.from',
    });
  });

  it('is silent when the words are long enough for one number per second', () => {
    expect(countdownIssues(plan({ from: 3 }, 22), ANALYSIS)).toEqual([]);
  });

  it('is silent when there is no countdown', () => {
    expect(countdownIssues(plan({ value: 1, label: 'x' }, 5, 'stat-counter'), ANALYSIS)).toEqual(
      [],
    );
  });

  it('skips a malformed from (the slot check reports it)', () => {
    expect(countdownIssues(plan({ from: 'ten' }, 5), ANALYSIS)).toEqual([]);
    expect(countdownIssues(plan({ from: 2.5 }, 5), ANALYSIS)).toEqual([]);
  });
});
