import { splitActiveRange, splitRow, type PlanIssue, type TimeRange } from '@reelsmith/schema';
import { smoothFacePath, type FacePoint } from '../domain/face-path.js';
import type { Rect, Size } from '../domain/geometry.js';
import { medianAim, type SplitWindow } from '../domain/split-band.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { readFaceSamples } from './face-track.js';
import type { ScheduledVisual } from './visual-setup.js';

/**
 * A split before the caption box is known: its time, its aim and (B-roll, decision 0014) which
 * half keeps the speaker; `speakerHalf` absent is the bottom, as for split visuals.
 */
export type SplitCandidate = Omit<SplitWindow, 'row'> & {
  /** The sandwich's band top, fixed at placement: it does not move with the caption rule. */
  readonly fixedRow?: number;
};

/**
 * Split-screen windows for one canvas: when each split visual is on screen and where its
 * speaker half aims. The window rule and split row are schema's, the same ones viz uses, so
 * the footage half and the visual half always cut together. A canvas that cannot split gets
 * none (viz draws the visual full-screen) and a warning.
 */
export interface SplitSetupInput {
  readonly visuals: readonly ScheduledVisual[];
  readonly frame: Size;
  readonly faceTracks: FaceTrackSource;
  readonly faceTrackPath?: string;
}

export interface SplitSetup {
  readonly splits: readonly SplitCandidate[];
  readonly issues: readonly PlanIssue[];
}

/**
 * The windows once the captions are laid out: none when they sit in the top half, where viz
 * draws split visuals full-screen instead.
 */
export function splitWindows(
  splits: readonly SplitCandidate[],
  frame: Size,
  captionBox: Rect | undefined,
): SplitWindow[] {
  const row = splitRow(frame, captionBox?.y);
  return splits.flatMap(({ fixedRow, ...split }) => {
    if (fixedRow !== undefined) return [{ ...split, row: fixedRow }];
    return row === undefined ? [] : [{ ...split, row }];
  });
}

function canvasFallback(count: number): PlanIssue {
  return {
    severity: 'warning',
    code: 'SPLIT_CANVAS_FALLBACK',
    path: 'visuals',
    message: `This canvas cannot split the screen, so ${String(count)} split visual${count === 1 ? ' is' : 's are'} drawn full-screen.`,
    hint: 'Split works on 9:16 and 1:1.',
  };
}

function faceMissing(problem: string): PlanIssue {
  return {
    severity: 'warning',
    code: 'FACE_TRACK_MISSING',
    path: 'visuals',
    message: `${problem} The speaker half of a split screen shows the middle of the frame.`,
    hint: 'Analyze the clip again with face tracking.',
  };
}

function wordsSource(item: ScheduledVisual): TimeRange {
  const first = item.words[0];
  const last = item.words.at(-1);
  return { startMs: first?.source.startMs ?? 0, endMs: last?.source.endMs ?? 0 };
}

async function facePath(input: SplitSetupInput): Promise<{ path: FacePoint[]; issue?: PlanIssue }> {
  const track = await readFaceSamples(input.faceTracks, input.faceTrackPath);
  if ('problem' in track) return { path: [], issue: faceMissing(track.problem) };
  return { path: smoothFacePath(track.samples) };
}

export async function setUpSplits(input: SplitSetupInput): Promise<SplitSetup> {
  const items = input.visuals.filter((item) => item.visual.layout === 'split');
  if (items.length === 0) return { splits: [], issues: [] };
  if (splitRow(input.frame) === undefined) {
    return { splits: [], issues: [canvasFallback(items.length)] };
  }
  const face = await facePath(input);
  const splits = items
    .map((item) => ({
      range: splitActiveRange(item.window, item.exitByMs),
      aim: medianAim(face.path, wordsSource(item)),
    }))
    .filter((split) => split.range.endMs > split.range.startMs);
  return { splits, issues: face.issue === undefined ? [] : [face.issue] };
}
