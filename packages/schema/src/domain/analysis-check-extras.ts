import type { TranscriptWord } from './analysis.js';
import { cameraAccentIssues } from './analysis-check-camera.js';
import { isInsideSpans } from './cut-spans.js';
import type { EditPlan } from './edit-plan.js';
import { formatPath, type PlanIssue } from './issues.js';
import type { TimeRange } from './time.js';

export interface ExtrasInput {
  readonly plan: Pick<EditPlan, 'visuals' | 'camera' | 'audio'>;
  readonly durationMs: number;
  /** The plan's cuts merged with mergeCutRanges. */
  readonly spans: readonly TimeRange[];
  readonly words: readonly TranscriptWord[];
}

function outOfRange(path: string, message: string, hint: string): PlanIssue {
  return { severity: 'error', code: 'OUT_OF_RANGE', path, message, hint };
}

function visualIssues({ plan, words }: ExtrasInput): PlanIssue[] {
  return (plan.visuals ?? []).flatMap((visual, i) => {
    if (visual.anchor.endWord < words.length) {
      return [];
    }
    const issue: PlanIssue = {
      severity: 'error',
      code: 'WORD_OUT_OF_RANGE',
      path: formatPath(['visuals', i, 'anchor', 'endWord']),
      message: `Visual "${visual.id}" ends at word ${String(visual.anchor.endWord)}, but the transcript has ${String(words.length)} words.`,
      hint: `Anchor it to words 0 to ${String(Math.max(words.length - 1, 0))}.`,
    };
    return [issue];
  });
}

function cameraIssues({ plan, durationMs, spans }: ExtrasInput): PlanIssue[] {
  const moves = plan.camera?.moves ?? [];
  const past = moves
    .map((move, i) => ({ move, i }))
    .filter(({ move }) => move.range.endMs > durationMs)
    .map(({ move, i }) =>
      outOfRange(
        formatPath(['camera', 'moves', i, 'range', 'endMs']),
        `Camera move "${move.id}" ends at ${String(move.range.endMs)} ms, after the clip ends at ${String(durationMs)} ms.`,
        `Set endMs to ${String(durationMs)} or less.`,
      ),
    );
  return [...past, ...cameraAccentIssues(moves, spans)];
}

function sfxIssues({ plan, durationMs, spans }: ExtrasInput): PlanIssue[] {
  return (plan.audio.sfx ?? []).flatMap((sfx, i): PlanIssue[] => {
    const path = formatPath(['audio', 'sfx', i, 'atMs']);
    if (sfx.atMs >= durationMs) {
      const text = `Sound "${sfx.id}" starts at ${String(sfx.atMs)} ms, after the clip ends.`;
      return [outOfRange(path, text, `Use a time before ${String(durationMs)} ms.`)];
    }
    if (!isInsideSpans({ startMs: sfx.atMs, endMs: sfx.atMs + 1 }, spans)) {
      return [];
    }
    return [
      {
        severity: 'warning',
        code: 'SFX_CUT',
        path,
        message: `Sound "${sfx.id}" starts inside a cut, so it will not play.`,
        hint: 'Move atMs to a kept moment, or remove the sound.',
      },
    ];
  });
}

/** Phase 2 checks: visual anchors, camera ranges and sound times against the analysis. */
export function checkPlanExtras(input: ExtrasInput): PlanIssue[] {
  return [...visualIssues(input), ...cameraIssues(input), ...sfxIssues(input)];
}
