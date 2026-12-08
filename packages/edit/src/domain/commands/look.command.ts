import type { Canvas, EditPlan, PlanIssue, Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import type { PlanSlices } from '../plan-slices.js';
import { prepareEdit } from '../slice-command.js';

type GradeInput = NonNullable<PlanSlices['grade']>;
type EditResult = Result<EditCommand, PlanIssue[]>;

/**
 * Sets the colour look: an owned LUT by id, blended by `strength` (0–1). The plan's grade
 * ranges are kept unless `ranges` is given, which replaces them (an empty list removes them).
 */
export function setGrade(plan: EditPlan, options: { readonly grade: GradeInput }): EditResult {
  const { lutId, strength = 1, ranges } = options.grade;
  const kept = ranges ?? plan.grade?.ranges;
  const value = { ...options.grade, ...(kept === undefined ? {} : { ranges: kept }) };
  const count = kept?.length ?? 0;
  const rangeText = count === 0 ? '' : ` with ${String(count)} range${count === 1 ? '' : 's'}`;
  return prepareEdit(plan, {
    key: 'grade',
    value,
    description: `Set grade to ${lutId} at ${String(Math.round(strength * 100))}%${rangeText}`,
  });
}

export function clearGrade(plan: EditPlan): EditResult {
  return prepareEdit(plan, { key: 'grade', value: undefined, description: 'Removed grade' });
}

type ReframeInput = NonNullable<PlanSlices['reframe']>;

/**
 * Sets how the clip is cropped on a canvas narrower or shorter than it: `face` follows the
 * speaker (the default when the plan has no `reframe`), `center` keeps the fixed centre crop.
 */
export function setReframe(
  plan: EditPlan,
  options: { readonly reframe: ReframeInput },
): EditResult {
  return prepareEdit(plan, {
    key: 'reframe',
    value: options.reframe,
    description: `Set reframe to ${options.reframe}`,
  });
}

/** Sets which output canvases (aspect ratios) to render. */
export function setCanvases(
  plan: EditPlan,
  options: { readonly canvases: readonly Canvas[] },
): EditResult {
  return prepareEdit(plan, {
    key: 'canvases',
    value: [...options.canvases],
    description: `Set canvases to ${options.canvases.join(', ')}`,
  });
}
