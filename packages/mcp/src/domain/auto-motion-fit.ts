import {
  buildTimeline,
  isAccentKind,
  type Analysis,
  type CameraMove,
  type EditPlan,
} from '@reelsmith/schema';
import { isAutoId } from './auto-motion.js';
import {
  longestFree,
  MIN_BASE_MS,
  overlaps,
  visualRanges,
  withEntrance,
} from './auto-motion-camera.js';

/** An auto move kept clear of the visuals: trimmed, or undefined when nothing useful is left. */
function fitted(
  move: CameraMove,
  visuals: ReturnType<typeof visualRanges>,
): CameraMove | undefined {
  if (isAccentKind(move.kind)) {
    return visuals.some((range) => overlaps(withEntrance(range), move.range)) ? undefined : move;
  }
  const free = longestFree(move.range, visuals);
  if (free === undefined || free.endMs - free.startMs < MIN_BASE_MS) return undefined;
  return free.startMs === move.range.startMs && free.endMs === move.range.endMs
    ? move
    : { ...move, range: free };
}

/**
 * The plan with its auto_motion moves (ids `auto-…`) moved out of split and full-screen
 * visuals added after the pass ran: a base move keeps its longest clear piece (or goes when
 * that is too short), an accent on a visual or its entrance goes. The user's own moves stay.
 */
export function fitAutoMovesToVisuals(plan: EditPlan, analysis: Analysis): EditPlan {
  const moves = plan.camera?.moves ?? [];
  if (!moves.some((move) => isAutoId(move.id))) return plan;
  const visuals = visualRanges({ plan, timeline: buildTimeline(plan, analysis) });
  if (visuals.length === 0) return plan;
  const kept = moves.flatMap((move) => {
    if (!isAutoId(move.id)) return [move];
    const fit = fitted(move, visuals);
    return fit === undefined ? [] : [fit];
  });
  const same = kept.length === moves.length && kept.every((move, i) => move === moves[i]);
  return same ? plan : { ...plan, camera: { ...plan.camera, moves: kept } };
}
