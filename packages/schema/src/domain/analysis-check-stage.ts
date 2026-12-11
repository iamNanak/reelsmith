import type { Analysis } from './analysis.js';
import { resolveAnchor } from './build-timeline.js';
import type { EditPlan } from './edit-plan.js';
import { formatPath, type PlanIssue } from './issues.js';
import type { TimeRange } from './time.js';
import type { Timeline } from './timeline.js';

export interface StageCheckInput {
  readonly plan: Pick<EditPlan, 'stages' | 'broll'>;
  readonly timeline: Timeline;
  readonly masks: Analysis['masks'];
  readonly wordCount: number;
}

interface Placed {
  readonly i: number;
  readonly id: string;
  readonly window: TimeRange;
}

const overlaps = (a: TimeRange, b: TimeRange): boolean =>
  a.startMs < b.endMs && b.startMs < a.endMs;

const stagePath = (i: number, ...rest: string[]) => formatPath(['stages', i, ...rest]);

function anchorIssues(input: StageCheckInput, placed: readonly Placed[]): PlanIssue[] {
  const found = new Set(placed.map((p) => p.i));
  return (input.plan.stages ?? []).flatMap((stage, i): PlanIssue[] => {
    if (stage.anchor.endWord >= input.wordCount) {
      const last = String(Math.max(input.wordCount - 1, 0));
      return [
        {
          severity: 'error',
          code: 'WORD_OUT_OF_RANGE',
          path: stagePath(i, 'anchor', 'endWord'),
          message: `Stage "${stage.id}" ends at word ${String(stage.anchor.endWord)}, but the transcript has ${String(input.wordCount)} words.`,
          hint: `Anchor it to words 0 to ${last}.`,
        },
      ];
    }
    if (found.has(i)) return [];
    return [
      {
        severity: 'warning',
        code: 'STAGE_WORDS_CUT',
        path: stagePath(i, 'anchor'),
        message: `Every word of stage "${stage.id}" is cut, so it never shows.`,
        hint: 'Anchor it to words the cuts keep, or remove the stage.',
      },
    ];
  });
}

function overlapIssues(placed: readonly Placed[]): PlanIssue[] {
  return placed.flatMap((later, k): PlanIssue[] => {
    const other = placed.slice(0, k).find((p) => overlaps(p.window, later.window));
    if (other === undefined) return [];
    return [
      {
        severity: 'error',
        code: 'STAGE_OVERLAP',
        path: stagePath(later.i, 'anchor'),
        message: `Stage "${later.id}" overlaps stage "${other.id}" in the finished reel.`,
        hint: 'Anchor the stages to separate words.',
      },
    ];
  });
}

function brollIssues(input: StageCheckInput, placed: readonly Placed[]): PlanIssue[] {
  const broll = (input.plan.broll ?? []).flatMap((item) => {
    const window = resolveAnchor(input.timeline, item.anchor);
    return window === undefined ? [] : [{ id: item.id, window }];
  });
  return placed.flatMap((p): PlanIssue[] => {
    const hit = broll.find((item) => overlaps(item.window, p.window));
    if (hit === undefined) return [];
    return [
      {
        severity: 'warning',
        code: 'STAGE_UNDER_BROLL',
        path: stagePath(p.i, 'anchor'),
        message: `Stage "${p.id}" overlaps B-roll "${hit.id}", which draws over it there.`,
        hint: 'Anchor the stage to words with no B-roll, or remove one of them.',
      },
    ];
  });
}

function maskIssues(input: StageCheckInput): PlanIssue[] {
  if (input.masks.person === 'ready') return [];
  return [
    {
      severity: 'error',
      code: 'STAGE_NO_PERSON',
      path: 'stages',
      message: `Stages cut the speaker out with person masks, but they are "${input.masks.person}" for this analysis.`,
      hint: 'Remove the stages, or analyze with person masks.',
    },
  ];
}

/** Analysis-dependent stage checks: anchors, cut words, overlaps, B-roll over them, masks. */
export function stageIssues(input: StageCheckInput): PlanIssue[] {
  const stages = input.plan.stages ?? [];
  if (stages.length === 0) return [];
  const placed = stages
    .flatMap((stage, i): Placed[] => {
      if (stage.anchor.endWord >= input.wordCount) return [];
      const window = resolveAnchor(input.timeline, stage.anchor);
      return window === undefined ? [] : [{ i, id: stage.id, window }];
    })
    .sort((a, b) => a.window.startMs - b.window.startMs || a.i - b.i);
  return [
    ...maskIssues(input),
    ...anchorIssues(input, placed),
    ...overlapIssues(placed),
    ...brollIssues(input, placed),
  ];
}
