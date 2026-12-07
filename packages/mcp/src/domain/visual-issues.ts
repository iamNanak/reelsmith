import type { Canvas, EditPlan, PlanIssue, Visual } from '@reelsmith/schema';

/** viz's `validateVisual` for one visual on one canvas; issue paths relative to the visual. */
export type ValidateVisualFn = (visual: Visual, canvas: Canvas) => PlanIssue[];

/**
 * Every visual checked on every canvas the plan renders (text that fits 16:9 may not fit
 * 9:16). Paths are moved under `visuals[i]`; the same problem on several canvases is reported
 * once, naming the canvases.
 */
export function visualIssues(plan: EditPlan, validate: ValidateVisualFn): PlanIssue[] {
  return (plan.visuals ?? []).flatMap((visual, i) => {
    const at = `visuals[${String(i)}]`;
    const found = new Map<string, { issue: PlanIssue; canvases: Canvas[] }>();
    for (const canvas of plan.canvases) {
      for (const issue of validate(visual, canvas)) {
        const key = `${issue.code} ${issue.path} ${issue.message}`;
        const seen = found.get(key);
        if (seen === undefined) found.set(key, { issue, canvases: [canvas] });
        else seen.canvases.push(canvas);
      }
    }
    return [...found.values()].map(({ issue, canvases }) => placed(issue, { at, canvases, plan }));
  });
}

function placed(
  issue: PlanIssue,
  where: { at: string; canvases: readonly Canvas[]; plan: EditPlan },
): PlanIssue {
  const path = issue.path === '' ? where.at : `${where.at}.${issue.path}`;
  const some = where.plan.canvases.length > 1 && where.canvases.length < where.plan.canvases.length;
  const message = some ? `${issue.message} (on ${where.canvases.join(', ')})` : issue.message;
  return { ...issue, path, message };
}

/**
 * Visual data that points at an image (before-after's `image`). Render draws images only from
 * its image source, which has none yet, so the image would be left out: say so now.
 */
export function visualImageIssues(plan: EditPlan): PlanIssue[] {
  return (plan.visuals ?? []).flatMap((visual, i) =>
    imagePaths(visual.data, `visuals[${String(i)}].data`).map((path) => ({
      severity: 'warning' as const,
      code: 'VISUAL_IMAGE_NOT_YET',
      path,
      message: 'Images inside visuals are not drawn yet; this part of the visual will be empty.',
      hint: 'Use a value and label instead of an image.',
    })),
  );
}

function imagePaths(value: unknown, path: string): string[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, inner]) => {
    const here = Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`;
    return key === 'image' && typeof inner === 'string' ? [here] : imagePaths(inner, here);
  });
}
