import type { Camera } from './camera.js';
import { formatPath, type PlanIssue } from './issues.js';

/** CAMERA_NOT_SORTED and CAMERA_OVERLAP: moves must run in order, one at a time. */
export function checkCameraOrder(camera: Camera | undefined): PlanIssue[] {
  const moves = camera?.moves ?? [];
  return moves.flatMap((move, i): PlanIssue[] => {
    const previous = moves[i - 1];
    if (previous === undefined || move.range.startMs >= previous.range.endMs) {
      return [];
    }
    const sorted = move.range.startMs >= previous.range.startMs;
    return [
      {
        severity: 'error',
        code: sorted ? 'CAMERA_OVERLAP' : 'CAMERA_NOT_SORTED',
        path: formatPath(['camera', 'moves', i, 'range', 'startMs']),
        message: sorted
          ? `Camera move "${move.id}" overlaps move "${previous.id}"`
          : `Camera move "${move.id}" starts before the move listed above it`,
        hint: sorted
          ? `Start it at or after ${String(previous.range.endMs)} ms.`
          : 'List camera moves in order of range.startMs, earliest first.',
      },
    ];
  });
}
