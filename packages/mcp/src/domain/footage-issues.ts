import {
  canvasSize,
  isAccentKind,
  type Analysis,
  type Canvas,
  type CameraMove,
  type EditPlan,
  type PlanIssue,
} from '@reelsmith/schema';

/**
 * FOOTAGE_UPSCALED (decision 0015): footage blown up past 1.3× looks soft on a phone. The scale
 * is the cover fit of the whole clip onto the canvas times the strongest camera move (an accent
 * inside a punch-in or zoom multiplies with it). A letterboxed clip's bars are found only at
 * render, so for it this is a lower bound: the blur-fill draws its picture larger still.
 */
const MAX_UPSCALE = 1.3;
/** Rounding slack, so exactly 1.3× passes. */
const EPSILON = 1e-6;

interface Peak {
  readonly scale: number;
  readonly ids: readonly string[];
}

export function footageIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const { width, height } = analysis.media;
  const peak = cameraPeak(plan.camera?.moves ?? []);
  return plan.canvases.flatMap((canvas) => {
    const size = canvasSize(canvas);
    const fit = Math.max(size.width / width, size.height / height);
    if (fit * peak.scale <= MAX_UPSCALE + EPSILON) return [];
    return [upscaleIssue({ canvas, fit, peak, landscape: width > height })];
  });
}

/** A move's peak scale; an accent inside a punch-in or zoom rides on top of it. */
function cameraPeak(moves: readonly CameraMove[]): Peak {
  let best: Peak = { scale: 1, ids: [] };
  for (const move of moves) {
    const host = isAccentKind(move.kind)
      ? moves.find(
          (h) =>
            !isAccentKind(h.kind) &&
            h.range.startMs <= move.range.startMs &&
            move.range.startMs < h.range.endMs,
        )
      : undefined;
    const scale = move.scale * (host?.scale ?? 1);
    if (scale > best.scale) {
      best = { scale, ids: host === undefined ? [move.id] : [host.id, move.id] };
    }
  }
  return best;
}

interface UpscaleInput {
  readonly canvas: Canvas;
  readonly fit: number;
  readonly peak: Peak;
  readonly landscape: boolean;
}

function upscaleIssue({ canvas, fit, peak, landscape }: UpscaleInput): PlanIssue {
  const x = (v: number) => `${v.toFixed(2)}×`;
  const footage = fit > MAX_UPSCALE + EPSILON;
  const moves = peak.ids.map((id) => `"${id}"`).join(' + ');
  const camera = peak.ids.length === 0 ? '' : `, ${x(fit * peak.scale)} at camera move ${moves}`;
  const message = `On ${canvas} the footage is scaled up ${x(fit)} to fill the frame${camera}; past ${x(MAX_UPSCALE)} it looks soft on a phone.`;
  if (!footage) {
    return warn(
      'camera.moves',
      message,
      `Lower the scale of ${moves} so the peak stays at ${x(MAX_UPSCALE)} or less (a punch-in of 1.1–1.15 with the default accent scale).`,
    );
  }
  const hint = landscape
    ? `Landscape footage is cropped and blown up to fill a vertical frame. Add the 16:9 canvas for a sharp horizontal version, use a higher-resolution original, or film vertically.`
    : 'The clip is smaller than the canvas. Use the original, higher-resolution file if there is one, and keep camera moves small.';
  return warn('canvases', message, hint);
}

function warn(path: string, message: string, hint: string): PlanIssue {
  return { severity: 'warning', code: 'FOOTAGE_UPSCALED', path, message, hint };
}
