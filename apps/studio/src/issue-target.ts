// Which timeline item a problem points at, including the talking-head limits that name a whole
// list ("visuals", "camera.moves"), and which group a problem belongs to.
import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';
import { buildTrackItems, issueMatches, type TrackItem } from './timeline/tracks.js';

const TALKING_HEAD = new Set([
  'FULL_SCREEN_SHARE_HIGH',
  'FACE_SHARE_LOW',
  'INSERTS_TOO_MANY',
  'PUNCH_INS_TOO_MANY',
  'HOOK_COVERED',
  'CUTAWAYS_TOO_CLOSE',
]);

export type IssueGroup = 'Talking-head limits' | 'Output check' | 'Plan';

export function issueGroup(issue: PlanIssue): IssueGroup {
  if (
    issue.message.startsWith('Output QA:') ||
    issue.code.startsWith('OUTPUT_') ||
    issue.code === 'CUT_IN_SOUND'
  )
    return 'Output check';
  return TALKING_HEAD.has(issue.code) ? 'Talking-head limits' : 'Plan';
}

/** The item the issue's path is in; a path naming a whole list picks its first item. */
export function issueItem(
  req: { plan: EditPlan; analysis: Analysis },
  issue: PlanIssue,
): TrackItem | undefined {
  if (issue.path === '') return undefined;
  const items = buildTrackItems({ ...req, issues: [] }).filter((i) => i.track !== 'words');
  return (
    items.find((i) => issueMatches(issue.path, i.path)) ??
    items.find((i) => i.path.startsWith(`${issue.path}[`))
  );
}

const TRACK_WORDS: Readonly<Record<string, string>> = {
  cuts: 'cut',
  captions: 'emphasis',
  featured: 'featured word',
  hook: 'hook',
  camera: 'camera move',
  grade: 'look',
  visuals: 'visual',
  music: 'music',
  sfx: 'sound',
};

export function itemLink(item: TrackItem): string {
  return `Show the ${TRACK_WORDS[item.track] ?? item.track}: ${item.label}`;
}
