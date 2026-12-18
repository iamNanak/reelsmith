import type { BrollItem, PlanIssue } from '@reelsmith/schema';
import { clipFrameMs, type BrollMedia } from '../domain/broll-media.js';
import type { PlacementInput } from './broll-place.js';

/** validateBroll's checks of one video or animated clip (decision 0014), and their wording. */
export interface MediaCheck {
  readonly item: BrollItem;
  readonly at: number;
  readonly media: BrollMedia;
  readonly places: readonly PlacementInput[];
  /** A collage tile: its number (0 = `path`) and its plan field. */
  readonly tile?: { readonly n: number; readonly field: string };
  /** A collage with a video tile: trimStartMs is used, so a picture does not call it ignored. */
  readonly trimUsed?: boolean;
}

/** "B-roll "id"", and " tile n" for a collage tile. */
export function who(check: MediaCheck): string {
  const tile = check.tile === undefined ? '' : ` tile ${String(check.tile.n + 1)}`;
  return `B-roll "${check.item.id}"${tile}`;
}

export const fieldOf = (check: MediaCheck): string => check.tile?.field ?? 'path';

function secs(ms: number): string {
  return (ms / 1000).toFixed(1);
}

function clipIssue(check: MediaCheck, issue: Omit<PlanIssue, 'path'>, field?: string): PlanIssue {
  return { ...issue, path: `broll[${String(check.at)}].${field ?? fieldOf(check)}` };
}

/**
 * Length checks for a clip: under one whole frame left after the trim (FFmpeg's accurate seek
 * would read nothing), or shorter than its words (last frame held).
 */
function clipLength(check: MediaCheck, windowMs: number | undefined): PlanIssue[] {
  const { item, media } = check;
  if (media.durationMs === undefined) return [];
  const length = media.durationMs - (item.trimStartMs ?? 0);
  if (length < clipFrameMs(media)) {
    return [
      clipIssue(
        check,
        {
          severity: 'error',
          code: 'BROLL_TRIM_PAST_END',
          message: `${who(check)} is only ${secs(media.durationMs)} s long, so trimStartMs ${String(item.trimStartMs ?? 0)} leaves not even one frame to play.`,
          hint: 'Use a trimStartMs at least one frame shorter than the clip.',
        },
        'trimStartMs',
      ),
    ];
  }
  if (windowMs === undefined || length >= windowMs) return [];
  return [
    clipIssue(check, {
      severity: 'warning',
      code: 'BROLL_CLIP_SHORT',
      message: `${who(check)} is ${secs(length)} s after the trim but its words last ${secs(windowMs)} s; its last frame is held.`,
      hint: 'Anchor it to fewer words, use a longer clip, or accept the held last frame.',
    }),
  ];
}

export function clipIssues(check: MediaCheck, windowMs: number | undefined): PlanIssue[] {
  const { item, media } = check;
  if (media.animated === true) {
    if (item.trimStartMs === undefined) return [];
    return [
      clipIssue(
        check,
        {
          severity: 'warning',
          code: 'BROLL_IGNORED_FIELD',
          message: `${who(check)} is an animated picture that loops, so trimStartMs is ignored.`,
          hint: 'Remove trimStartMs; it is for video clips.',
        },
        'trimStartMs',
      ),
    ];
  }
  const hdr: PlanIssue[] =
    media.hdr === true
      ? [
          clipIssue(check, {
            severity: 'warning',
            code: 'BROLL_HDR_APPROXIMATE',
            message: `${who(check)} is HDR, so its colours are only approximated.`,
            hint: 'Export the clip as SDR (H.264) for exact colours.',
          }),
        ]
      : [];
  return [...clipLength(check, windowMs), ...hdr];
}
