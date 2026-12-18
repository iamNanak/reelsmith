import type { Analysis } from './analysis.js';
import { BROLL_MIN_HOLD_MS, BROLL_MIN_MS, BROLL_PICTURE_COUNTS, type BrollItem } from './broll.js';
import { resolveAnchor } from './build-timeline.js';
import type { EditPlan } from './edit-plan.js';
import { formatPath, type PlanIssue } from './issues.js';
import type { TimeRange } from './time.js';
import type { Timeline } from './timeline.js';

export interface BrollCheckInput {
  readonly plan: Pick<EditPlan, 'broll' | 'visuals'>;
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

function error(code: string, path: string, text: { message: string; hint: string }): PlanIssue {
  return { severity: 'error', code, path, ...text };
}

function brollPath(i: number, ...rest: string[]): string {
  return formatPath(['broll', i, ...rest]);
}

function placedBroll(input: BrollCheckInput): Placed[] {
  return (input.plan.broll ?? []).flatMap((item, i): Placed[] => {
    const window = resolveAnchor(input.timeline, item.anchor);
    return window === undefined ? [] : [{ i, id: item.id, window }];
  });
}

function wordIssues({ plan, wordCount }: BrollCheckInput): PlanIssue[] {
  return (plan.broll ?? []).flatMap((item, i): PlanIssue[] => {
    if (item.anchor.endWord < wordCount) return [];
    return [
      error('WORD_OUT_OF_RANGE', brollPath(i, 'anchor', 'endWord'), {
        message: `B-roll "${item.id}" ends at word ${String(item.anchor.endWord)}, but the transcript has ${String(wordCount)} words.`,
        hint: `Anchor it to words 0 to ${String(Math.max(wordCount - 1, 0))}.`,
      }),
    ];
  });
}

function cutIssues(input: BrollCheckInput, placed: readonly Placed[]): PlanIssue[] {
  const found = new Set(placed.map((p) => p.i));
  return (input.plan.broll ?? []).flatMap((item, i): PlanIssue[] => {
    if (found.has(i) || item.anchor.endWord >= input.wordCount) return [];
    return [
      error('BROLL_WORD_CUT', brollPath(i, 'anchor'), {
        message: `Every word of B-roll "${item.id}" is cut, so it would never show.`,
        hint: 'Anchor it to words the cuts keep, or remove the B-roll.',
      }),
    ];
  });
}

function shortIssues(placed: readonly Placed[]): PlanIssue[] {
  return placed.flatMap((p): PlanIssue[] => {
    const ms = p.window.endMs - p.window.startMs;
    if (ms >= BROLL_MIN_MS) return [];
    return [
      error('BROLL_TOO_SHORT', brollPath(p.i, 'anchor'), {
        message: `B-roll "${p.id}" is on screen for ${String(Math.round(ms))} ms, too short to read.`,
        hint: `Anchor it to words that last at least ${String(BROLL_MIN_MS)} ms.`,
      }),
    ];
  });
}

function overlapIssues(placed: readonly Placed[]): PlanIssue[] {
  return placed.flatMap((later): PlanIssue[] => {
    const other = placed.find(
      (p) =>
        p.i !== later.i &&
        overlaps(p.window, later.window) &&
        (p.window.startMs < later.window.startMs ||
          (p.window.startMs === later.window.startMs && p.i < later.i)),
    );
    if (other === undefined) return [];
    return [
      error('BROLL_OVERLAP', brollPath(later.i, 'anchor'), {
        message: `B-roll "${later.id}" overlaps B-roll "${other.id}" in the finished reel.`,
        hint: 'Anchor the B-roll items to separate words.',
      }),
    ];
  });
}

function visualIssues(input: BrollCheckInput, placed: readonly Placed[]): PlanIssue[] {
  const visuals = (input.plan.visuals ?? []).flatMap((visual) => {
    const window = resolveAnchor(input.timeline, visual.anchor);
    return window === undefined ? [] : [{ id: visual.id, window }];
  });
  return placed.flatMap((p): PlanIssue[] => {
    const hit = visuals.find((visual) => overlaps(visual.window, p.window));
    if (hit === undefined) return [];
    return [
      error('BROLL_OVERLAPS_VISUAL', brollPath(p.i, 'anchor'), {
        message: `B-roll "${p.id}" overlaps visual "${hit.id}" in the finished reel.`,
        hint: 'Anchor the B-roll to words where no data visual is shown.',
      }),
    ];
  });
}

function fieldIssues({ plan, masks }: BrollCheckInput): PlanIssue[] {
  return (plan.broll ?? []).flatMap((item, i): PlanIssue[] => {
    const issues: PlanIssue[] = [];
    if (item.layout === 'cutout' && masks.person !== 'ready') {
      issues.push(
        error('BROLL_CUTOUT_NO_PERSON', brollPath(i, 'layout'), {
          message: `B-roll "${item.id}" uses cutout, which needs person masks, but they are "${masks.person}" for this analysis.`,
          hint: 'Use a layout other than cutout, or analyze with person masks.',
        }),
      );
    }
    if (item.position !== undefined && item.layout !== 'overlay') {
      issues.push({
        severity: 'warning',
        code: 'BROLL_IGNORED_FIELD',
        path: brollPath(i, 'position'),
        message: `B-roll "${item.id}" sets position, which only the overlay layout uses.`,
        hint: 'Remove position, or change the layout to overlay.',
      });
    }
    return issues;
  });
}

const COUNT_HINTS: Partial<Record<BrollItem['layout'], string>> = {
  sequence: 'Give path and 1 to 11 extraPaths: the pictures show one at a time.',
  collage: 'Give path and 1 to 3 extraPaths: the pictures show together in a grid.',
};
const SPLIT_COUNT_HINT = 'Give path and at most 3 extraPaths: the top picture changes in turn.';

function countIssue(item: BrollItem, i: number): PlanIssue[] {
  const count = BROLL_PICTURE_COUNTS[item.layout];
  const have = 1 + (item.extraPaths ?? []).length;
  if (count === undefined) {
    if (item.extraPaths === undefined) return [];
    return [
      {
        severity: 'warning',
        code: 'BROLL_IGNORED_FIELD',
        path: brollPath(i, 'extraPaths'),
        message: `B-roll "${item.id}" sets extraPaths, which only split-top, sequence and collage use.`,
        hint: 'Remove extraPaths, or change the layout to split-top, sequence or collage.',
      },
    ];
  }
  if (have >= count.min && have <= count.max) return [];
  const wanted =
    count.min === count.max ? String(count.min) : `${String(count.min)}–${String(count.max)}`;
  return [
    error('BROLL_PICTURE_COUNT', brollPath(i, 'extraPaths'), {
      message: `${item.layout} B-roll "${item.id}" has ${String(have)} picture${have === 1 ? '' : 's'}; it needs ${wanted} (path plus extraPaths).`,
      hint: COUNT_HINTS[item.layout] ?? SPLIT_COUNT_HINT,
    }),
  ];
}

/** holdMs times a run of pictures: one picture alone has nothing to hold against. */
function holdIgnored(item: BrollItem, i: number): PlanIssue[] {
  if (item.holdMs === undefined || (item.extraPaths ?? []).length > 0) return [];
  return [
    {
      severity: 'warning',
      code: 'BROLL_IGNORED_FIELD',
      path: brollPath(i, 'holdMs'),
      message: `B-roll "${item.id}" sets holdMs but has one picture, so nothing changes.`,
      hint: 'Remove holdMs, or add extraPaths to split-top, sequence or collage.',
    },
  ];
}

/**
 * A run whose window cannot give every picture BROLL_MIN_HOLD_MS: the last ones never show. A
 * collage shows its pictures together, so it is never a run here.
 */
function runIssues(input: BrollCheckInput, placed: readonly Placed[]): PlanIssue[] {
  const items = input.plan.broll ?? [];
  return placed.flatMap((p): PlanIssue[] => {
    const item = items[p.i];
    if (item?.layout === 'collage') return [];
    const count = 1 + (item?.extraPaths ?? []).length;
    const hold = item?.holdMs ?? (p.window.endMs - p.window.startMs) / count;
    const fits = Math.floor(
      (p.window.endMs - p.window.startMs) / Math.max(hold, BROLL_MIN_HOLD_MS),
    );
    if (count === 1 || fits >= count) return [];
    return [
      {
        severity: 'warning',
        code: 'BROLL_RUN_TOO_SHORT',
        path: brollPath(p.i, 'extraPaths'),
        message: `B-roll "${p.id}" shows ${String(count)} pictures in ${String(Math.round(p.window.endMs - p.window.startMs))} ms; at ${String(BROLL_MIN_HOLD_MS)} ms or more each, only ${String(fits)} fit, so the rest are left out.`,
        hint: 'Anchor it to more words, or use fewer pictures.',
      },
    ];
  });
}

/** Picture counts and the fields only some layouts read. */
function pictureIssues({ plan }: BrollCheckInput): PlanIssue[] {
  return (plan.broll ?? []).flatMap((item, i) => [...countIssue(item, i), ...holdIgnored(item, i)]);
}

/** Analysis-dependent B-roll checks (decision 0014): anchors, cuts, length, overlaps, masks. */
export function brollIssues(input: BrollCheckInput): PlanIssue[] {
  if ((input.plan.broll ?? []).length === 0) return [];
  const placed = placedBroll(input);
  return [
    ...wordIssues(input),
    ...cutIssues(input, placed),
    ...shortIssues(placed),
    ...overlapIssues(placed),
    ...visualIssues(input, placed),
    ...fieldIssues(input),
    ...pictureIssues(input),
    ...runIssues(input, placed),
  ];
}
