import {
  ACCENT_LENGTH_MS,
  ACCENT_SCALES,
  isAccentKind,
  PUNCH_LEAD_MS,
  type Camera,
  type CameraMove,
} from './camera.js';
import { formatPath, type PlanIssue } from './issues.js';

interface Indexed {
  readonly move: CameraMove;
  readonly i: number;
}

/** When a move starts having an effect: a punch eases in 120 ms before its moment. */
function effectStartMs(move: CameraMove): number {
  return move.kind === 'punch' ? move.range.startMs - PUNCH_LEAD_MS : move.range.startMs;
}

function overlapIssue(current: Indexed, previous: CameraMove): PlanIssue {
  const lead =
    current.move.kind === 'punch' ? ` (a punch starts ${String(PUNCH_LEAD_MS)} ms early)` : '';
  const earliest = previous.range.endMs + (current.move.kind === 'punch' ? PUNCH_LEAD_MS : 0);
  return {
    severity: 'error',
    code: 'CAMERA_OVERLAP',
    path: formatPath(['camera', 'moves', current.i, 'range', 'startMs']),
    message: `Camera move "${current.move.id}" overlaps move "${previous.id}"${lead}`,
    hint: `Start it at or after ${String(earliest)} ms.`,
  };
}

/** CAMERA_OVERLAP within one layer: base moves one at a time, accents one at a time. */
function overlaps(layer: readonly Indexed[]): PlanIssue[] {
  return layer.flatMap((current, k): PlanIssue[] => {
    const previous = layer[k - 1];
    if (previous === undefined || effectStartMs(current.move) >= previous.move.range.endMs) {
      return [];
    }
    return [overlapIssue(current, previous.move)];
  });
}

function notSorted(moves: readonly CameraMove[]): PlanIssue[] {
  return moves.flatMap((move, i): PlanIssue[] => {
    const previous = moves[i - 1];
    if (previous === undefined || move.range.startMs >= previous.range.startMs) return [];
    return [
      {
        severity: 'error',
        code: 'CAMERA_NOT_SORTED',
        path: formatPath(['camera', 'moves', i, 'range', 'startMs']),
        message: `Camera move "${move.id}" starts before the move listed above it`,
        hint: 'List camera moves in order of range.startMs, earliest first.',
      },
    ];
  });
}

/**
 * CAMERA_NOT_SORTED and CAMERA_OVERLAP: every move is listed by start; base moves (punch-in,
 * zoom) run one at a time, and so do accents (punch, hit). An accent may run inside a base move.
 */
export function checkCameraOrder(camera: Camera | undefined): PlanIssue[] {
  const moves = camera?.moves ?? [];
  const unsorted = notSorted(moves);
  if (unsorted.length > 0) return unsorted;
  const indexed = moves.map((move, i) => ({ move, i }));
  const accents = indexed.filter(({ move }) => isAccentKind(move.kind));
  const bases = indexed.filter(({ move }) => !isAccentKind(move.kind));
  return [...overlaps(bases), ...overlaps(accents)];
}

function accentIssues({ move, i }: Indexed): PlanIssue[] {
  if (!isAccentKind(move.kind)) return [];
  const issues: PlanIssue[] = [];
  const length = move.range.endMs - move.range.startMs;
  if (length < ACCENT_LENGTH_MS.min || length > ACCENT_LENGTH_MS.max) {
    issues.push({
      severity: 'error',
      code: 'CAMERA_ACCENT_RANGE',
      path: formatPath(['camera', 'moves', i, 'range', 'endMs']),
      message: `Accent "${move.id}" lasts ${String(length)} ms; a ${move.kind} lasts ${String(ACCENT_LENGTH_MS.min)} to ${String(ACCENT_LENGTH_MS.max)} ms.`,
      hint: `Set endMs ${String(ACCENT_LENGTH_MS.min)} to ${String(ACCENT_LENGTH_MS.max)} ms after startMs (about 400 ms suits most words).`,
    });
  }
  const range = ACCENT_SCALES[move.kind];
  if (move.scale < range.min || move.scale > range.max) {
    issues.push({
      severity: 'error',
      code: 'CAMERA_SCALE_RANGE',
      path: formatPath(['camera', 'moves', i, 'scale']),
      message: `A ${move.kind} of scale ${String(move.scale)} is too strong or too weak to read as an accent.`,
      hint: `Use a scale from ${String(range.min)} to ${String(range.max)}, or leave it out for ${String(range.default)}.`,
    });
  }
  return issues;
}

/** CAMERA_ACCENT_RANGE and CAMERA_SCALE_RANGE: an accent's length and peak scale per kind. */
export function checkCameraAccents(camera: Camera | undefined): PlanIssue[] {
  return (camera?.moves ?? []).flatMap((move, i) => accentIssues({ move, i }));
}
