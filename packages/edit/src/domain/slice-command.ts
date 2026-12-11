import {
  err,
  ok,
  parseEditPlan,
  type EditPlan,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { deepEqual } from './deep-equal.js';
import type { EditCommand } from './edit-command.js';
import { noChange, planChanged } from './edit-issues.js';
import { readSlice, writeSlice, type PlanSlices, type SliceKey } from './plan-slices.js';

/** Where each slice lives in the plan, for issue paths. */
const SLICE_PATHS: Readonly<Record<SliceKey, string>> = {
  cuts: 'cuts',
  captions: 'captions',
  style: 'style',
  canvases: 'canvases',
  visuals: 'visuals',
  camera: 'camera',
  broll: 'broll',
  stages: 'stages',
  grade: 'grade',
  reframe: 'reframe',
  music: 'audio.music',
  sfx: 'audio.sfx',
};

interface SliceSwap<K extends SliceKey> {
  readonly key: K;
  readonly from: PlanSlices[K];
  readonly to: PlanSlices[K];
}

/**
 * Replaces one slice, but only when it still holds what the command expects, then parses the
 * whole plan again (zod plus shape checks), so the result is always a valid plan.
 */
function swapSlice<K extends SliceKey>(
  plan: EditPlan,
  swap: SliceSwap<K>,
): Result<EditPlan, PlanIssue[]> {
  if (!deepEqual(readSlice(plan, swap.key), swap.from)) {
    return err([planChanged(SLICE_PATHS[swap.key])]);
  }
  return parseEditPlan(writeSlice(plan, swap.key, swap.to));
}

interface SliceChange<K extends SliceKey> {
  readonly key: K;
  readonly before: PlanSlices[K];
  readonly after: PlanSlices[K];
}

function sliceCommand<K extends SliceKey>(
  change: SliceChange<K>,
  description: string,
): EditCommand {
  const { key, before, after } = change;
  return {
    description,
    apply: (plan) => swapSlice(plan, { key, from: before, to: after }),
    undo: (plan) => swapSlice(plan, { key, from: after, to: before }),
  };
}

export interface SliceEdit<K extends SliceKey> {
  readonly key: K;
  /** The new value of the slice; undefined clears an optional one. */
  readonly value: PlanSlices[K];
  readonly description: string;
}

/**
 * Turns a proposed new slice value into a command. The value is checked by parsing the plan
 * it would produce; the parsed (defaults filled) value is what the command stores, so undo
 * restores the exact slice that was there before.
 */
export function prepareEdit<K extends SliceKey>(
  plan: EditPlan,
  edit: SliceEdit<K>,
): Result<EditCommand, PlanIssue[]> {
  const parsed = parseEditPlan(writeSlice(plan, edit.key, edit.value));
  if (!parsed.ok) {
    return err(parsed.error);
  }
  const before = structuredClone(readSlice(plan, edit.key));
  const after = structuredClone(readSlice(parsed.value, edit.key));
  if (deepEqual(before, after)) {
    return err([noChange(edit.description)]);
  }
  return ok(sliceCommand({ key: edit.key, before, after }, edit.description));
}
