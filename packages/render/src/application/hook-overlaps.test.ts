import type { BrollItem, EditPlan, Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { hookBrollIssues } from './hook-overlaps.js';

/** Ten words, one a second, kept whole: word i is on screen from i s to i s + 900 ms. */
const timeline: Timeline = {
  durationMs: 10_000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 10_000, outputStartMs: 0 }],
  words: Array.from({ length: 10 }, (_, i) => {
    const range = { startMs: i * 1000, endMs: i * 1000 + 900 };
    return { i, text: `w${String(i)}`, emphasis: false, source: range, output: range };
  }),
};

function item(id: string, layout: BrollItem['layout'], words: [number, number]): BrollItem {
  return {
    id,
    path: '/pics/a.jpg',
    anchor: { startWord: words[0], endWord: words[1] },
    layout,
  };
}

function plan(broll: BrollItem[]): EditPlan {
  return { broll } as unknown as EditPlan;
}

describe('hookBrollIssues', () => {
  it('lets the opening split-top run in the hook, only noting it shares the card', () => {
    const issues = hookBrollIssues(plan([item('open', 'split-top', [0, 1])]), timeline, 2500);
    expect(issues.map((issue) => issue.code)).toEqual(['BROLL_HOOK_OVERLAP']);
  });

  it('full in the hook → BROLL_HOOK_DELAYED "starts after the hook"; ends before → "is not shown"', () => {
    const issues = hookBrollIssues(
      plan([
        item('late', 'full', [1, 4]),
        item('gone', 'split-bottom', [0, 1]),
        item('ok', 'fit', [6, 7]),
      ]),
      timeline,
      2500,
    );
    expect(issues.map((issue) => [issue.code, issue.path, issue.severity])).toEqual([
      ['BROLL_HOOK_DELAYED', 'broll[0]', 'warning'],
      ['BROLL_HOOK_DELAYED', 'broll[1]', 'warning'],
    ]);
    expect(issues[0]?.message).toContain('starts after the hook');
    expect(issues[1]?.message).toContain('is not shown');
  });

  it('a delay that leaves under 600 ms is "not shown", as the schedule drops it', () => {
    const [issue] = hookBrollIssues(plan([item('short', 'cutout', [1, 2])]), timeline, 2400);
    expect(issue?.message).toContain('is not shown');
  });

  it('overlay in the hook → BROLL_HOOK_OVERLAP; no hook → no issues', () => {
    const broll = plan([item('o', 'overlay', [0, 1]), item('c', 'card', [5, 6])]);
    const issues = hookBrollIssues(broll, timeline, 1500);
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['BROLL_HOOK_OVERLAP', 'broll[0]'],
    ]);
    expect(issues[0]?.message).toContain('the hook card is drawn above it');
    expect(hookBrollIssues(broll, timeline, undefined)).toEqual([]);
    expect(hookBrollIssues(plan([]), timeline, 1500)).toEqual([]);
  });
});
