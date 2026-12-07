import {
  closestKey,
  type Analysis,
  type Canvas,
  type EditPlan,
  type PlanIssue,
} from '@reelsmith/schema';

/** Phase 1 renders vertical reels only; the schema already allows the other shapes. */
const SUPPORTED_CANVASES: readonly Canvas[] = ['9:16'];

export interface CapabilityFacts {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly styleIds: readonly string[];
  readonly trackIds: readonly string[];
}

/** What this engine can do today, checked against what the plan asks for. */
export function capabilityIssues(facts: CapabilityFacts): PlanIssue[] {
  return [
    ...canvasIssues(facts.plan),
    ...phase2Issues(facts.plan),
    ...styleIssues(facts.plan, facts.styleIds),
    ...musicIssues(facts.plan, facts.trackIds),
    ...maskIssues(facts.analysis),
  ];
}

/**
 * Plan fields the schema already allows for Phase 2 but this engine does not draw yet. Without
 * this check plan_edit would accept them and the reel would silently lack them.
 */
function phase2Issues(plan: EditPlan): PlanIssue[] {
  const asked: [path: string, used: boolean][] = [
    ['visuals', (plan.visuals?.length ?? 0) > 0],
    ['camera', (plan.camera?.moves.length ?? 0) > 0],
    ['grade', plan.grade !== undefined],
    ['audio.sfx', (plan.audio.sfx?.length ?? 0) > 0],
  ];
  return asked
    .filter(([, used]) => used)
    .map(([path]) => ({
      severity: 'error' as const,
      code: 'FEATURE_NOT_YET',
      path,
      message: `${path} is not supported by this engine yet.`,
      hint: `Remove ${path} from the plan for now.`,
    }));
}

function canvasIssues(plan: EditPlan): PlanIssue[] {
  return plan.canvases.flatMap((canvas, i) =>
    SUPPORTED_CANVASES.includes(canvas)
      ? []
      : [
          {
            severity: 'error' as const,
            code: 'CANVAS_NOT_YET',
            path: `canvases[${String(i)}]`,
            message: `The ${canvas} canvas is not supported yet.`,
            hint: `Use ${SUPPORTED_CANVASES.map((c) => `"${c}"`).join(', ')} for now.`,
          },
        ],
  );
}

function styleIssues(plan: EditPlan, styleIds: readonly string[]): PlanIssue[] {
  if (styleIds.includes(plan.style.id)) {
    return [];
  }
  const guess = closestKey(plan.style.id, styleIds);
  const known = styleIds.map((id) => `"${id}"`).join(', ');
  const hint =
    guess === undefined
      ? `Available styles: ${known}.`
      : `Did you mean "${guess}"? Available styles: ${known}.`;
  return [
    {
      severity: 'error',
      code: 'STYLE_NOT_FOUND',
      path: 'style.id',
      message: `There is no style "${plan.style.id}".`,
      hint,
    },
  ];
}

function musicIssues(plan: EditPlan, trackIds: readonly string[]): PlanIssue[] {
  const music = plan.audio.music;
  if (music === undefined || trackIds.includes(music.trackId)) {
    return [];
  }
  const guess = closestKey(music.trackId, trackIds);
  const known =
    trackIds.length === 0 ? 'none are installed' : trackIds.map((id) => `"${id}"`).join(', ');
  const hint =
    guess === undefined
      ? `Available tracks: ${known}. Or remove audio.music.`
      : `Did you mean "${guess}"?`;
  return [
    {
      severity: 'error',
      code: 'MUSIC_TRACK_NOT_FOUND',
      path: 'audio.music.trackId',
      message: `There is no music track "${music.trackId}".`,
      hint,
    },
  ];
}

function maskIssues(analysis: Analysis): PlanIssue[] {
  if (analysis.masks.person === 'ready') {
    return [];
  }
  return [
    {
      severity: 'warning',
      code: 'PERSON_MASK_UNAVAILABLE',
      path: '',
      message:
        'No person mask for this clip, so big text is drawn in front of the speaker instead of behind.',
    },
  ];
}
