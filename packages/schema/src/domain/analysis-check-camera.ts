import { isAccentKind, type CameraMove } from './camera.js';
import { isInsideSpans } from './cut-spans.js';
import { formatPath, type PlanIssue } from './issues.js';
import type { TimeRange } from './time.js';

/** Accents closer than this in the finished reel read as a shake, not an emphasis. */
const ACCENT_GAP_MS = 1000;
/** More accents than this and none of them stands out. */
const MAX_ACCENTS = 3;

interface Accent {
  readonly move: CameraMove;
  readonly i: number;
}

/** Where a kept source moment lands in the reel: minus every cut before it. */
function outputMs(sourceMs: number, spans: readonly TimeRange[]): number {
  const removed = spans
    .filter((span) => span.endMs <= sourceMs)
    .reduce((sum, span) => sum + span.endMs - span.startMs, 0);
  return sourceMs - removed;
}

function inCut(move: CameraMove, spans: readonly TimeRange[]): boolean {
  const moment = { startMs: move.range.startMs, endMs: move.range.startMs + 1 };
  return isInsideSpans(moment, spans);
}

function cutIssue({ move, i }: Accent): PlanIssue {
  return {
    severity: 'warning',
    code: 'CAMERA_ACCENT_CUT',
    path: formatPath(['camera', 'moves', i, 'range', 'startMs']),
    message: `The moment of ${move.kind} "${move.id}" is inside a cut, so it will not play.`,
    hint: 'Put range.startMs on the start of a kept, stressed word.',
  };
}

function closeIssues(kept: readonly Accent[], spans: readonly TimeRange[]): PlanIssue[] {
  return kept.flatMap((accent, k): PlanIssue[] => {
    const previous = kept[k - 1];
    if (previous === undefined) return [];
    const gap =
      outputMs(accent.move.range.startMs, spans) - outputMs(previous.move.range.startMs, spans);
    if (gap >= ACCENT_GAP_MS) return [];
    return [
      {
        severity: 'warning',
        code: 'CAMERA_ACCENTS_CLOSE',
        path: formatPath(['camera', 'moves', accent.i, 'range', 'startMs']),
        message: `Accent "${accent.move.id}" lands ${String(gap)} ms after "${previous.move.id}" in the reel; accents this close feel like a shake.`,
        hint: `Keep accents at least ${String(ACCENT_GAP_MS)} ms apart, or drop one.`,
      },
    ];
  });
}

function manyIssue(count: number): PlanIssue[] {
  if (count <= MAX_ACCENTS) return [];
  return [
    {
      severity: 'warning',
      code: 'CAMERA_ACCENTS_MANY',
      path: 'camera.moves',
      message: `The plan has ${String(count)} accents; with more than ${String(MAX_ACCENTS)} none of them stands out.`,
      hint: 'Keep accents for the hook, the twist and one key number.',
    },
  ];
}

/** CAMERA_ACCENT_CUT, CAMERA_ACCENTS_CLOSE and CAMERA_ACCENTS_MANY, all warnings. */
export function cameraAccentIssues(
  moves: readonly CameraMove[],
  spans: readonly TimeRange[],
): PlanIssue[] {
  const accents = moves
    .map((move, i) => ({ move, i }))
    .filter(({ move }) => isAccentKind(move.kind));
  const kept = accents.filter(({ move }) => !inCut(move, spans));
  return [
    ...accents.filter(({ move }) => inCut(move, spans)).map(cutIssue),
    ...closeIssues(kept, spans),
    ...manyIssue(accents.length),
  ];
}
