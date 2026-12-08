import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { buildTimeline } from './build-timeline.js';
import { checkPlanAgainstAnalysis } from './check-plan-against-analysis.js';
import { GradeSchema } from './grade.js';
import { gradeRangeTimes } from './grade-range-times.js';
import { checkPlanShape } from './plan-shape-rules.js';

// Fixture output times: word 0 500–700, word 1 750–1100, word 3 1400–1500, word 4 1550–1800,
// word 8 2800–3400, word 9 3500–3900; the reel is 5800 ms. Word 2 (the filler) is cut.
type Words = readonly [number, number];

function grade(...ranges: Words[]) {
  return {
    lutId: 'neutral',
    strength: 0,
    ranges: ranges.map(([startWord, endWord]) => ({
      anchor: { startWord, endWord },
      lutId: 'warm',
    })),
  };
}

function times(...ranges: Words[]) {
  const plan = parsedPlan({ grade: grade(...ranges) });
  return gradeRangeTimes(plan.grade, buildTimeline(plan, parsedAnalysis()));
}

function codes(...ranges: Words[]) {
  const plan = parsedPlan({ grade: grade(...ranges) });
  return [...checkPlanShape(plan), ...checkPlanAgainstAnalysis(plan, parsedAnalysis())].map(
    (issue) => `${issue.severity}:${issue.code}`,
  );
}

describe('GradeSchema ranges', () => {
  it('defaults a range strength to 1 and keeps old grades valid', () => {
    expect(GradeSchema.parse(grade([0, 1])).ranges?.[0]?.strength).toBe(1);
    expect(GradeSchema.parse({ lutId: 'warm' })).toEqual({ lutId: 'warm', strength: 1 });
  });

  it('rejects an anchor that ends before it starts', () => {
    expect(GradeSchema.safeParse(grade([3, 1])).success).toBe(false);
  });
});

describe('gradeRangeTimes', () => {
  it('places a range on its kept words with full fades', () => {
    expect(times([0, 1])).toEqual([
      expect.objectContaining({
        index: 0,
        startMs: 500,
        endMs: 1100,
        fadeInMs: 500,
        fadeOutMs: 500,
      }),
    ]);
  });

  it('shares a short gap between two ranges, half each', () => {
    const [first, second] = times([0, 1], [3, 4]);
    expect(first?.fadeOutMs).toBe(150);
    expect(second?.fadeInMs).toBe(150);
    expect(first?.fadeInMs).toBe(500);
  });

  it('clamps the fades to the reel start and end', () => {
    const plan = parsedPlan({ grade: grade([0, 9]), cuts: [] });
    const analysis = parsedAnalysis({ media: { ...parsedAnalysis().media, durationMs: 6300 } });
    const [time] = gradeRangeTimes(plan.grade, buildTimeline(plan, analysis));
    expect(time).toMatchObject({ startMs: 500, endMs: 6100, fadeInMs: 500, fadeOutMs: 200 });
  });

  it('skips a range whose words are all cut, keeping plan indexes', () => {
    expect(times([2, 2], [8, 9]).map((time) => time.index)).toEqual([1]);
  });

  it('returns nothing without a grade or ranges', () => {
    const plan = parsedPlan();
    expect(gradeRangeTimes(plan.grade, buildTimeline(plan, parsedAnalysis()))).toEqual([]);
  });
});

describe('grade range checks', () => {
  it('passes well-spaced ranges', () => {
    expect(codes([0, 1], [8, 9])).toEqual([]);
  });

  it('errors on overlapping or unsorted ranges', () => {
    expect(codes([0, 4], [3, 6])).toContain('error:GRADE_RANGE_OVERLAP');
    expect(codes([8, 9], [0, 1])).toContain('error:GRADE_RANGE_OVERLAP');
  });

  it('errors on a word past the transcript', () => {
    expect(codes([8, 10])).toEqual(['error:WORD_OUT_OF_RANGE']);
  });

  it('warns when every word is cut', () => {
    expect(codes([2, 2])).toEqual(['warning:GRADE_RANGE_CUT']);
  });

  it('warns when two ranges sit too close', () => {
    expect(codes([0, 1], [3, 4])).toEqual(['warning:GRADE_RANGES_CLOSE']);
  });

  it('warns past three ranges', () => {
    expect(codes([0, 0], [1, 1], [8, 8], [9, 9])).toContain('warning:GRADE_RANGES_MANY');
  });
});
