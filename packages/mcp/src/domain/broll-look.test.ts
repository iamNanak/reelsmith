import { buildTimeline, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { exampleAnalysis, examplePlanJson } from '../../test/fixtures.js';
import { brollLookTimes, brollPlanLook } from './broll-look.js';

function planWith(anchors: [number, number][]): EditPlan {
  const broll = anchors.map(([startWord, endWord], i) => ({
    id: `pic-${String(i)}`,
    path: `/p/${String(i)}.jpg`,
    anchor: { startWord, endWord },
    layout: 'card',
  }));
  const parsed = parseEditPlan({ ...examplePlanJson(), broll });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

describe('brollLookTimes', () => {
  it("is each B-roll window's middle in output ms, in plan order", () => {
    const analysis = exampleAnalysis();
    const plan = planWith([
      [13, 16],
      [0, 3],
    ]);
    const words = buildTimeline(plan, analysis).words;
    const out = (i: number) => words.find((w) => w.i === i)?.output;
    // 13–16 sit after the 1.5 s dead-air cut and the um cut, so they move earlier.
    const later = Math.round(((out(13)?.startMs ?? 0) + (out(16)?.endMs ?? 0)) / 2);
    const first = Math.round(((out(0)?.startMs ?? 0) + (out(3)?.endMs ?? 0)) / 2);
    expect(brollLookTimes(plan, analysis)).toEqual([later, first]);
    expect(later).toBeLessThan(7300);
  });

  it('skips a B-roll whose words are all cut, and is empty without B-roll', () => {
    const analysis = exampleAnalysis();
    expect(brollLookTimes(planWith([[8, 8]]), analysis)).toEqual([]);
    expect(brollLookTimes(planWith([]), analysis)).toEqual([]);
  });
});

describe('brollPlanLook', () => {
  it('names each time for look', () => {
    expect(brollPlanLook([950, 4200])).toMatch(
      /^B-roll: after render, call look with atMs \[950, 4200\]/,
    );
  });
});
