import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { splitIssues } from './analysis-check-split.js';
import { buildTimeline } from './build-timeline.js';
import { canvasSize, type Canvas } from './canvas.js';
import { checkPlanAgainstAnalysis } from './check-plan-against-analysis.js';
import type { EditPlanInput } from './edit-plan.js';
import { splitActiveRange, splitRow } from './split-layout.js';
import type { Timeline } from './timeline.js';

// Fixture output times: words 0–1 500–1100, words 3–9 1400–3900 (word 2 is cut).
type Layout = 'split' | 'full-screen';

function visual(id: string, [startWord, endWord]: readonly [number, number], layout: Layout) {
  return {
    id,
    template: 'stat-counter',
    anchor: { startWord, endWord },
    layout,
    data: {},
  };
}

function codes(changes: Partial<EditPlanInput>) {
  const plan = parsedPlan(changes);
  return checkPlanAgainstAnalysis(plan, parsedAnalysis()).map((issue) => issue.code);
}

describe('split rules', () => {
  it('splits 9:16 and 1:1 at half height, and no other canvas', () => {
    const rows = (['9:16', '1:1', '16:9', '4:5', '4:3'] as Canvas[]).map((c) =>
      splitRow(canvasSize(c)),
    );
    expect(rows).toEqual([960, 540, undefined, undefined, undefined]);
  });

  it('does not split when the captions sit in the top half', () => {
    expect(splitRow(canvasSize('9:16'), 1300)).toBe(960);
    expect(splitRow(canvasSize('9:16'), 960)).toBe(960);
    expect(splitRow(canvasSize('9:16'), 300)).toBeUndefined();
  });

  it('is on screen exactly over its words, cut short by the next visual', () => {
    expect(splitActiveRange({ startMs: 500, endMs: 3000 })).toEqual({ startMs: 500, endMs: 3000 });
    expect(splitActiveRange({ startMs: 500, endMs: 3000 }, 2000)).toEqual({
      startMs: 500,
      endMs: 2000,
    });
    expect(splitActiveRange({ startMs: 500, endMs: 3000 }, 400)).toEqual({
      startMs: 500,
      endMs: 500,
    });
  });
});

describe('split checks', () => {
  it('passes a 2.5 s split on 9:16', () => {
    expect(codes({ visuals: [visual('v', [3, 9], 'split')] })).toEqual([]);
  });

  it('warns on a split under one second', () => {
    expect(codes({ visuals: [visual('v', [0, 1], 'split')] })).toEqual(['SPLIT_TOO_SHORT']);
  });

  it('warns on a split over six seconds', () => {
    const word = (i: number, startMs: number, endMs: number) => ({
      i,
      text: 'w',
      emphasis: false,
      source: { startMs, endMs },
      output: { startMs, endMs },
    });
    const timeline: Timeline = {
      durationMs: 9000,
      segments: [{ sourceStartMs: 0, sourceEndMs: 9000, outputStartMs: 0 }],
      words: [word(0, 0, 400), word(1, 6500, 7000)],
    };
    const plan = parsedPlan({ visuals: [visual('v', [0, 1], 'split')] });
    expect(splitIssues({ plan, timeline }).map((issue) => issue.code)).toEqual(['SPLIT_TOO_LONG']);
  });

  describe('stepped boards', () => {
    const word = (i: number, startMs: number, endMs: number) => ({
      i,
      text: 'w',
      emphasis: false,
      source: { startMs, endMs },
      output: { startMs, endMs },
    });
    const issuesFor = (lastMs: number, data: Record<string, unknown>) => {
      const timeline: Timeline = {
        durationMs: 30_000,
        segments: [{ sourceStartMs: 0, sourceEndMs: 30_000, outputStartMs: 0 }],
        words: [word(0, 0, 400), word(1, lastMs - 500, lastMs)],
      };
      const plan = parsedPlan({ visuals: [{ ...visual('v', [0, 1], 'split'), data }] });
      return splitIssues({ plan, timeline });
    };
    const steps = { actions: [{ type: 'set' }] };

    it('allows 15 s with actions, and warns at 21 s naming 20 s', () => {
      expect(issuesFor(15_000, steps)).toEqual([]);
      const issues = issuesFor(21_000, steps);
      expect(issues.map((issue) => issue.code)).toEqual(['SPLIT_TOO_LONG']);
      expect(issues[0]?.hint).toContain('20000 ms');
      expect(issues[0]?.hint).toContain('a layout that keeps the face');
      expect(issues[0]?.hint).toContain('if the template has one');
    });

    it('keeps the 6 s limit without actions or with an empty list', () => {
      for (const data of [{}, { actions: [] }, { actions: 'x' }]) {
        expect(issuesFor(15_000, data).map((issue) => issue.code)).toEqual(['SPLIT_TOO_LONG']);
      }
      expect(issuesFor(15_000, {})[0]?.hint).toContain('6000 ms (2–5 s works best)');
    });
  });

  it('warns when another visual overlaps the split', () => {
    const visuals = [visual('v', [3, 9], 'split'), visual('w', [8, 9], 'full-screen')];
    expect(codes({ visuals })).toEqual(['SPLIT_OVERLAP']);
  });

  it('warns when a camera move overlaps the split in source time', () => {
    const camera = { moves: [{ id: 'z', range: { startMs: 5000, endMs: 5600 } }] };
    expect(codes({ visuals: [visual('v', [3, 9], 'split')], camera })).toEqual(['CAMERA_IN_SPLIT']);
    const before = { moves: [{ id: 'z', range: { startMs: 0, endMs: 1000 } }] };
    expect(codes({ visuals: [visual('v', [3, 9], 'split')], camera: before })).toEqual([]);
  });

  it('warns once per canvas that cannot split', () => {
    const plan = { visuals: [visual('v', [3, 9], 'split')], canvases: ['9:16', '16:9', '1:1'] };
    expect(codes(plan as Partial<EditPlanInput>)).toEqual(['SPLIT_CANVAS']);
    expect(codes({ canvases: ['16:9'] })).toEqual([]);
  });

  it('ignores a split whose words are all cut (render warns VISUAL_WORDS_CUT)', () => {
    const plan = parsedPlan({ visuals: [visual('v', [2, 2], 'split')] });
    const timeline = buildTimeline(plan, parsedAnalysis());
    expect(splitIssues({ plan, timeline })).toEqual([]);
  });
});
