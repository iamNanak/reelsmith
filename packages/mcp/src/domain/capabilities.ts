import { formatBytes } from '@reelsmith/platform';
import { closestKey, type Analysis, type EditPlan, type PlanIssue } from '@reelsmith/schema';

/** How to install a music track that is not on this machine yet. */
interface TrackInstall {
  readonly call: string;
  readonly sizeBytes: number;
}

/**
 * What the engine knows about, for checking a plan before it is saved. Every canvas, camera
 * move, grade, sound effect and visual the schema allows is drawn now (Phase 2); what is left
 * to check is that each id the plan names exists.
 */
export interface CapabilityFacts {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly styleIds: readonly string[];
  /** Every catalogue music track, installed or not. */
  readonly trackIds: readonly string[];
  /** Catalogue tracks not downloaded yet → the install_assets call and the download size. */
  readonly trackInstall?: Readonly<Record<string, TrackInstall>>;
  /** Bundled colour LUTs (`grade.lutId`). */
  readonly lutIds: readonly string[];
  /** Bundled sound effects (`audio.sfx[].trackId`). */
  readonly sfxIds: readonly string[];
  /** Saved clone_style profiles (`style.profileId`). */
  readonly profileIds: readonly string[];
}

/** What this engine can do today, checked against what the plan asks for. */
export function capabilityIssues(facts: CapabilityFacts): PlanIssue[] {
  const { plan } = facts;
  return [
    ...styleIssues(plan, facts.styleIds),
    ...musicIssues(plan, facts),
    ...gradeIssues(plan, facts.lutIds),
    ...sfxIssues(plan, facts.sfxIds),
    ...profileIssues(plan, facts.profileIds),
    ...faceIssues(plan, facts.analysis),
    ...maskIssues(facts.analysis),
  ];
}

interface UnknownId {
  readonly id: string;
  readonly known: readonly string[];
  readonly code: string;
  readonly path: string;
  /** "style", "music track", … */
  readonly noun: string;
  /** Said when nothing is installed or nothing is close. */
  readonly fallback?: string;
}

/** An unknown id, with a did-you-mean and every known id so the agent can pick one. */
function unknownId(req: UnknownId): PlanIssue {
  const guess = closestKey(req.id, req.known);
  const known =
    req.known.length === 0 ? 'none are installed' : req.known.map((id) => `"${id}"`).join(', ');
  const list = `Available ${req.noun}s: ${known}.${req.fallback === undefined ? '' : ` ${req.fallback}`}`;
  return {
    severity: 'error',
    code: req.code,
    path: req.path,
    message: `There is no ${req.noun} "${req.id}".`,
    hint: guess === undefined ? list : `Did you mean "${guess}"? ${list}`,
  };
}

function styleIssues(plan: EditPlan, styleIds: readonly string[]): PlanIssue[] {
  if (styleIds.includes(plan.style.id)) {
    return [];
  }
  const req = { id: plan.style.id, known: styleIds, code: 'STYLE_NOT_FOUND', path: 'style.id' };
  return [unknownId({ ...req, noun: 'style' })];
}

/** An unknown track is an error; a catalogue track not downloaded yet only warns (render fails). */
function musicIssues(
  plan: EditPlan,
  facts: Pick<CapabilityFacts, 'trackIds' | 'trackInstall'>,
): PlanIssue[] {
  const music = plan.audio.music;
  const { trackIds } = facts;
  if (music === undefined) {
    return [];
  }
  if (trackIds.includes(music.trackId)) {
    const install = facts.trackInstall?.[music.trackId];
    return install === undefined ? [] : [notInstalled(music.trackId, install)];
  }
  return [
    unknownId({
      id: music.trackId,
      known: trackIds,
      code: 'MUSIC_TRACK_NOT_FOUND',
      path: 'audio.music.trackId',
      noun: 'music track',
      fallback: 'Or remove audio.music.',
    }),
  ];
}

function notInstalled(trackId: string, install: TrackInstall): PlanIssue {
  const size = formatBytes(install.sizeBytes);
  return {
    severity: 'warning',
    code: 'ASSET_NOT_INSTALLED',
    path: 'audio.music.trackId',
    message: `The music track "${trackId}" is not installed on this machine yet (${size} to download), so render will fail until it is.`,
    hint: `Tell the user the size, then call ${install.call}.`,
  };
}

function gradeIssues(plan: EditPlan, lutIds: readonly string[]): PlanIssue[] {
  const grade = plan.grade;
  if (grade === undefined) return [];
  const used = [
    { id: grade.lutId, path: 'grade.lutId', fallback: 'Or remove grade.' },
    ...(grade.ranges ?? []).map((range, i) => ({
      id: range.lutId,
      path: `grade.ranges[${String(i)}].lutId`,
      fallback: 'Or remove the range.',
    })),
  ];
  return used
    .filter(({ id }) => !lutIds.includes(id))
    .map((req) => unknownId({ ...req, known: lutIds, code: 'LUT_NOT_FOUND', noun: 'colour LUT' }));
}

function sfxIssues(plan: EditPlan, sfxIds: readonly string[]): PlanIssue[] {
  return (plan.audio.sfx ?? []).flatMap((sfx, i) =>
    sfxIds.includes(sfx.trackId)
      ? []
      : [
          unknownId({
            id: sfx.trackId,
            known: sfxIds,
            code: 'SFX_NOT_FOUND',
            path: `audio.sfx[${String(i)}].trackId`,
            noun: 'sound effect',
          }),
        ],
  );
}

function profileIssues(plan: EditPlan, profileIds: readonly string[]): PlanIssue[] {
  const id = plan.style.profileId;
  if (id === undefined || profileIds.includes(id)) {
    return [];
  }
  return [
    unknownId({
      id,
      known: profileIds,
      code: 'STYLE_PROFILE_NOT_FOUND',
      path: 'style.profileId',
      noun: 'style profile',
      fallback: 'Make one with clone_style, or remove style.profileId.',
    }),
  ];
}

/** A move aimed at the face needs the clip's face track; without it render aims at the centre. */
function faceIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const aimed = (plan.camera?.moves ?? []).some((move) => move.target === 'face');
  if (!aimed || analysis.faces === 'ready') {
    return [];
  }
  return [
    {
      severity: 'warning',
      code: 'FACE_TRACK_MISSING',
      path: 'camera.moves',
      message: `This clip has no face track (faces: ${analysis.faces ?? 'not analysed'}), so camera moves aimed at the face use the frame centre.`,
      hint: 'Give the move a fixed target such as { "x": 0.5, "y": 0.35 }, or fetch the face model and analyze again.',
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
