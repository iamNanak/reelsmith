import { drawsTranslation } from '@reelsmith/render';
import { canvasSize, type Canvas, type EditPlan, type PlanIssue } from '@reelsmith/schema';
import { faceCircleCaptionLimit, faceCircleGeometry } from '@reelsmith/viz';

/** The caption band's top on a canvas (render's band: the tallest page the plan can draw). */
interface BandTop {
  readonly y: number;
}

/** Why the plan's captions sit where they do: what it changed from the style, in plan fields. */
interface CaptionCause {
  readonly cause: string;
  readonly fix: string;
}

const STYLE_DEFAULT: CaptionCause = {
  cause: "the style's caption design",
  fix: 'a smaller captions.tweaks.sizePx, a larger captions.tweaks.bottomY or a one-line caption preset',
};

function captionCauses(plan: EditPlan): CaptionCause[] {
  const { captions } = plan;
  const tweaks = captions.tweaks ?? {};
  const lines = tweaks.lines;
  return [
    ...(drawsTranslation(captions)
      ? [{ cause: 'the translation line', fix: 'captions.translation.show false' }]
      : []),
    ...(tweaks.sizePx === undefined
      ? []
      : [
          {
            cause: `captions.tweaks.sizePx ${String(tweaks.sizePx)}`,
            fix: 'a smaller captions.tweaks.sizePx',
          },
        ]),
    ...(tweaks.bottomY === undefined
      ? []
      : [
          {
            cause: `captions.tweaks.bottomY ${String(tweaks.bottomY)}`,
            fix: 'a larger captions.tweaks.bottomY',
          },
        ]),
    ...(typeof lines === 'object' && lines.max === 2
      ? [{ cause: 'two-line captions.tweaks.lines', fix: 'captions.tweaks.lines max 1' }]
      : []),
    ...(captions.preset === undefined
      ? []
      : [{ cause: `captions.preset "${captions.preset}"`, fix: 'another caption preset' }]),
  ];
}

/** "a", "a and b", "a, b and c" (or with "or"). */
function joined(parts: readonly string[], last: 'and' | 'or'): string {
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} ${last} ${parts.at(-1) ?? ''}`;
}

/** Whether a face-circle on this canvas is drawn full-screen: the same call render makes. */
function fallsBack(canvas: Canvas, band: BandTop | undefined): boolean {
  return faceCircleGeometry(canvasSize(canvas), band?.y) === undefined;
}

function faceCircleIndexes(plan: EditPlan): number[] {
  return (plan.visuals ?? []).flatMap((v, index) => (v.layout === 'face-circle' ? [index] : []));
}

/** Where the reel is drawn: render's caption band per canvas, and the canvases checked. */
export interface FaceCircleFrames {
  /** None for a canvas without captions (render then has no caption box either). */
  readonly bands: ReadonlyMap<Canvas, BandTop>;
  /** Default: the plan's canvases. Output QA checks only the canvas it rendered. */
  readonly canvases?: readonly Canvas[];
}

/**
 * The face-circle visuals (by index) drawn full-screen on at least one of the canvases: one
 * with no room for the layout, or captions starting above faceCircleCaptionLimit. The
 * talking-head limits are one set per plan, not per canvas, so a visual counts as full-screen
 * when any canvas draws it so (the worst canvas sets the budget).
 */
export function faceCircleFullScreen(
  plan: EditPlan,
  { bands, canvases = plan.canvases }: FaceCircleFrames,
): ReadonlySet<number> {
  const any = canvases.some((canvas) => fallsBack(canvas, bands.get(canvas)));
  return new Set(any ? faceCircleIndexes(plan) : []);
}

function fallbackIssue(plan: EditPlan, at: { canvas: Canvas; top: number; limit: number }) {
  const indexes = faceCircleIndexes(plan);
  const visuals = plan.visuals ?? [];
  const listed = indexes.map((i) => `visuals[${String(i)}] (${visuals[i]?.id ?? ''})`);
  const causes = captionCauses(plan);
  const shown = causes.length === 0 ? [STYLE_DEFAULT] : causes;
  const verb = indexes.length === 1 ? 'is' : 'are';
  const issue: PlanIssue = {
    severity: 'warning',
    code: 'FACE_CIRCLE_FALLBACK',
    path: indexes.length === 1 ? `visuals[${String(indexes[0])}].layout` : 'visuals',
    message: `On ${at.canvas} the captions start at y ${String(at.top)} (their tallest page, with ${joined(
      shown.map((c) => c.cause),
      'and',
    )}), above y ${String(at.limit)}, the highest top that leaves room under a face-circle's board, so ${listed.join(', ')} ${verb} drawn full-screen there.`,
    hint: `Move the captions down (${joined(
      shown.map((c) => c.fix),
      'or',
    )}), or use layout "split" or "full-screen".`,
  };
  return issue;
}

/**
 * FACE_CIRCLE_FALLBACK per canvas whose caption band starts too high for the face-circle's
 * board. The band holds every caption box render lays out, so a canvas without this warning
 * keeps its circle at render; render repeats the code from the real pages. A canvas that has
 * no room at all is render's FACE_CIRCLE_CANVAS_FALLBACK, not this.
 */
export function faceCircleFallbackIssues(
  plan: EditPlan,
  bands: ReadonlyMap<Canvas, BandTop>,
): PlanIssue[] {
  if (faceCircleIndexes(plan).length === 0) return [];
  return plan.canvases.flatMap((canvas) => {
    const band = bands.get(canvas);
    const limit = faceCircleCaptionLimit(canvasSize(canvas));
    if (band === undefined || limit === undefined || !fallsBack(canvas, band)) return [];
    return [fallbackIssue(plan, { canvas, top: band.y, limit })];
  });
}
