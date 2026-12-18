import type { Analysis, Canvas, EditPlan, PlanIssue, Visual } from '@reelsmith/schema';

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
 * Where render may move the captions, so the visuals' caption check cannot be exact. Off 9:16
 * render moves the captions just below or above the speaker's face when the face would cover
 * them (render-scene.ts, keepCaptionsOffFace), from the face track mapped through encode's
 * per-frame reframe crop. That crop is worked out only when the clip is rendered, so plan_edit
 * checks the visuals against the style's usual caption place and says so here, once.
 */
export function movableCaptionIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const hasVisuals = (plan.visuals ?? []).length > 0;
  if (!hasVisuals || !plan.captions.enabled || analysis.faces !== 'ready') return [];
  const canvases = plan.canvases.filter((canvas) => canvas !== '9:16');
  if (canvases.length === 0) return [];
  return [
    {
      severity: 'warning',
      code: 'VISUAL_CAPTIONS_MAY_MOVE',
      path: 'visuals',
      message: `On ${canvases.join(', ')} the captions move off the speaker's face when it would cover them, which is only known at render time. The visuals were checked against the captions' usual place; one that does not fit beside the moved captions is left out of the frame there.`,
      hint: 'Keep visual text short, or check those canvases with look after rendering.',
    },
  ];
}

/** Every file a plan's visuals point at (`image`, video's `video`, receipt-card's `logo`). */
export function visualImages(plan: EditPlan): ImageRef[] {
  return (plan.visuals ?? []).flatMap((visual, i) =>
    imagePaths(visual.data, `visuals[${String(i)}].data`),
  );
}

const ABSOLUTE = /^(?:\/|[A-Za-z]:[\\/])/u;

/**
 * Render draws an image from its absolute path on this computer, or leaves it out. An image
 * that is not an absolute path, or that `missing` lists, is an error now rather than an empty
 * box in the reel.
 */
export function visualImageIssues(plan: EditPlan, missing: ReadonlySet<string>): PlanIssue[] {
  return visualImages(plan).flatMap(({ path, file }): PlanIssue[] => {
    if (!ABSOLUTE.test(file)) {
      return [
        {
          severity: 'error',
          code: 'VISUAL_IMAGE_PATH',
          path,
          message: `"${file}" is not an absolute path; render reads images by full path.`,
          hint: 'Use the path get_broll returned.',
        },
      ];
    }
    if (!missing.has(file)) return [];
    return [
      {
        severity: 'error',
        code: 'VISUAL_IMAGE_MISSING',
        path,
        message: `No file at ${file}.`,
        hint: 'Call get_broll again for this B-roll, or pick another one with find_broll.',
      },
    ];
  });
}

interface ImageRef {
  /** Where in the plan, e.g. `visuals[2].data.image`. */
  readonly path: string;
  /** The image file it names. */
  readonly file: string;
}

/** `icon:<name>` and `emoji:<emoji>` are glyphs, not files (tested trimmed, like the viz picture slot). */
const GLYPH_REF = /^(?:icon|emoji):/u;
const IMAGE_KEYS = new Set(['image', 'video', 'logo']);

function imagePaths(value: unknown, path: string): ImageRef[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, inner]) => {
    const here = Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`;
    if (IMAGE_KEYS.has(key) && typeof inner === 'string') {
      return GLYPH_REF.test(inner.trim()) ? [] : [{ path: here, file: inner }];
    }
    return imagePaths(inner, here);
  });
}
