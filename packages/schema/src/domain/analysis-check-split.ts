import { resolveAnchor } from './build-timeline.js';
import { canvasSize } from './canvas.js';
import type { EditPlan } from './edit-plan.js';
import { formatPath, type PlanIssue } from './issues.js';
import { splitRow } from './split-layout.js';
import type { TimeRange } from './time.js';
import type { Timeline } from './timeline.js';

/** A split shorter than this reads as a glitch; longer than SPLIT_MAX_MS hides the speaker. */
const SPLIT_MIN_MS = 1000;
const SPLIT_MAX_MS = 6000;
/** A stepped board (data.actions, a non-empty list) keeps changing, so it may stay longer. */
const SPLIT_STEPPED_MAX_MS = 20_000;

export interface SplitCheckInput {
  readonly plan: Pick<EditPlan, 'visuals' | 'camera' | 'canvases'>;
  readonly timeline: Timeline;
}

interface Placed {
  readonly i: number;
  readonly id: string;
  readonly split: boolean;
  /** The visual's data is an object with a non-empty `actions` array. */
  readonly stepped: boolean;
  readonly output: TimeRange;
  /** Source ms of the first kept word's start to the last kept word's end. */
  readonly source: TimeRange;
}

/** Looks at `data` structurally; this package must not import @reelsmith/viz. */
function hasActions(data: unknown): boolean {
  if (typeof data !== 'object' || data === null) return false;
  const actions = (data as { actions?: unknown }).actions;
  return Array.isArray(actions) && actions.length > 0;
}

function placedVisuals({ plan, timeline }: SplitCheckInput): Placed[] {
  return (plan.visuals ?? []).flatMap((visual, i): Placed[] => {
    const output = resolveAnchor(timeline, visual.anchor);
    const words = timeline.words.filter(
      (w) => w.i >= visual.anchor.startWord && w.i <= visual.anchor.endWord,
    );
    const first = words.at(0);
    const last = words.at(-1);
    if (output === undefined || first === undefined || last === undefined) return [];
    const source = { startMs: first.source.startMs, endMs: last.source.endMs };
    return [
      {
        i,
        id: visual.id,
        split: visual.layout === 'split',
        stepped: hasActions(visual.data),
        output,
        source,
      },
    ];
  });
}

const overlaps = (a: TimeRange, b: TimeRange): boolean =>
  a.startMs < b.endMs && b.startMs < a.endMs;

function warn(code: string, path: string, text: { message: string; hint: string }): PlanIssue {
  return { severity: 'warning', code, path, ...text };
}

function lengthIssue(split: Placed): PlanIssue[] {
  const ms = split.output.endMs - split.output.startMs;
  const path = formatPath(['visuals', split.i, 'anchor']);
  if (ms < SPLIT_MIN_MS) {
    return [
      warn('SPLIT_TOO_SHORT', path, {
        message: `Split visual "${split.id}" is on screen for ${String(Math.round(ms))} ms; a split this short reads as a glitch.`,
        hint: `Anchor it to words that last at least ${String(SPLIT_MIN_MS)} ms (2–5 s works best).`,
      }),
    ];
  }
  const max = split.stepped ? SPLIT_STEPPED_MAX_MS : SPLIT_MAX_MS;
  if (ms <= max) return [];
  const hint = split.stepped
    ? `Keep a stepped split under ${String(SPLIT_STEPPED_MAX_MS)} ms, or use a layout that keeps the face (lower-plate or behind-speaker) if the template has one.`
    : `Keep a split under ${String(SPLIT_MAX_MS)} ms (2–5 s works best), or use full-screen.`;
  return [
    warn('SPLIT_TOO_LONG', path, {
      message: `Split visual "${split.id}" is on screen for ${String(Math.round(ms))} ms, hiding half the speaker that long.`,
      hint,
    }),
  ];
}

function overlapIssues(split: Placed, all: readonly Placed[]): PlanIssue[] {
  return all
    .filter((other) => other.i !== split.i && overlaps(other.output, split.output))
    .map((other) =>
      warn('SPLIT_OVERLAP', formatPath(['visuals', split.i, 'anchor']), {
        message: `Split visual "${split.id}" overlaps visual "${other.id}"; the one that starts first is cut short when the other starts.`,
        hint: 'Anchor the visuals to separate words.',
      }),
    );
}

function cameraIssues(split: Placed, plan: SplitCheckInput['plan']): PlanIssue[] {
  return (plan.camera?.moves ?? []).flatMap((move, i): PlanIssue[] => {
    if (!overlaps(move.range, split.source)) return [];
    return [
      warn('CAMERA_IN_SPLIT', formatPath(['camera', 'moves', i, 'range']), {
        message: `Camera move "${move.id}" overlaps split visual "${split.id}"; the camera holds still during the split.`,
        hint: 'Move the camera move before or after the split, or remove it.',
      }),
    ];
  });
}

function canvasIssues(plan: SplitCheckInput['plan']): PlanIssue[] {
  if (!(plan.visuals ?? []).some((visual) => visual.layout === 'split')) return [];
  return plan.canvases.flatMap((canvas, i): PlanIssue[] => {
    if (splitRow(canvasSize(canvas)) !== undefined) return [];
    return [
      warn('SPLIT_CANVAS', formatPath(['canvases', i]), {
        message: `The ${canvas} canvas cannot split the screen, so split visuals show full-screen there.`,
        hint: 'Split works on 9:16 and 1:1.',
      }),
    ];
  });
}

/** SPLIT_TOO_SHORT, SPLIT_TOO_LONG, SPLIT_OVERLAP, CAMERA_IN_SPLIT and SPLIT_CANVAS (warnings). */
export function splitIssues(input: SplitCheckInput): PlanIssue[] {
  const all = placedVisuals(input);
  const splits = all.filter((placed) => placed.split);
  return [
    ...splits.flatMap((split) => [
      ...lengthIssue(split),
      ...overlapIssues(split, all),
      ...cameraIssues(split, input.plan),
    ]),
    ...canvasIssues(input.plan),
  ];
}
