import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { AnalysisSchema } from './analysis.js';
import { stageIssues } from './analysis-check-stage.js';
import { buildTimeline } from './build-timeline.js';
import { EditPlanSchema } from './edit-plan.js';

/** 20 words, word i at i*1000 ms and 500 ms long. */
function analysisWith(person: 'none' | 'ready' = 'ready') {
  const base = parsedAnalysis();
  return AnalysisSchema.parse({
    ...base,
    media: { ...base.media, durationMs: 21_000 },
    masks: { person },
    transcript: {
      ...base.transcript,
      words: Array.from({ length: 20 }, (_, i) => ({
        i,
        text: `w${String(i)}`,
        range: { startMs: i * 1000, endMs: i * 1000 + 500 },
        confidence: 0.9,
        filler: false,
      })),
    },
  });
}

const stage = (id: string, words: readonly [number, number], more = {}) => ({
  id,
  anchor: { startWord: words[0], endWord: words[1] },
  ...more,
});

function run(input: Record<string, unknown>, person: 'none' | 'ready' = 'ready') {
  const analysis = analysisWith(person);
  const plan = parsedPlan({
    cuts: [],
    style: { id: 'billboard' },
    ...input,
  });
  const timeline = buildTimeline(plan, analysis);
  return stageIssues({
    plan,
    timeline,
    masks: analysis.masks,
    wordCount: analysis.transcript.words.length,
  });
}

const codes = (issues: readonly { code: string }[]) => issues.map((i) => i.code);

describe('StageSchema', () => {
  it('takes a stage with a speaker place and a backdrop, and leaves both optional', () => {
    const base = parsedPlan({ style: { id: 'billboard' } });
    const plan = EditPlanSchema.parse({
      ...base,
      stages: [
        stage('s1', [1, 3], { speaker: { position: 'right', scale: 0.45 }, backdrop: 'speaker' }),
        stage('s2', [4, 6]),
      ],
    });
    expect(plan.stages?.[1]).toEqual({ id: 's2', anchor: { startWord: 4, endWord: 6 } });
  });

  it('refuses a speaker scale under 0.3 and an unknown position', () => {
    const base = parsedPlan({ style: { id: 'billboard' } });
    const bad = (speaker: unknown) =>
      EditPlanSchema.safeParse({ ...base, stages: [stage('s1', [1, 3], { speaker })] }).success;
    expect(bad({ position: 'center', scale: 0.2 })).toBe(false);
    expect(bad({ position: 'top', scale: 0.5 })).toBe(false);
  });
});

describe('stageIssues', () => {
  it('is silent for a plan without stages or with good ones', () => {
    expect(run({})).toEqual([]);
    expect(run({ stages: [stage('s1', [1, 3]), stage('s2', [4, 6])] })).toEqual([]);
  });

  it('needs person masks', () => {
    expect(codes(run({ stages: [stage('s1', [1, 3])] }, 'none'))).toEqual(['STAGE_NO_PERSON']);
  });

  it('flags words past the transcript, all-cut stages and overlaps', () => {
    const cuts = [{ id: 'c1', range: { startMs: 7_000, endMs: 9_600 }, reason: 'manual' }];
    const issues = run({
      cuts,
      stages: [
        stage('s1', [1, 3]),
        stage('s2', [3, 5]),
        stage('s3', [7, 9]),
        stage('s4', [18, 25]),
      ],
    });
    expect(codes(issues)).toEqual(['STAGE_WORDS_CUT', 'WORD_OUT_OF_RANGE', 'STAGE_OVERLAP']);
    expect(issues.find((i) => i.code === 'STAGE_OVERLAP')?.path).toBe('stages[1].anchor');
  });

  it('warns when B-roll draws over a stage', () => {
    const broll = [
      { id: 'b1', path: '/p/a.jpg', anchor: { startWord: 2, endWord: 2 }, layout: 'full' },
    ];
    const issues = run({ broll, stages: [stage('s1', [1, 3])] });
    expect(issues).toMatchObject([{ severity: 'warning', code: 'STAGE_UNDER_BROLL' }]);
  });
});
