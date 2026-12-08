import { toOutputMs, type PlanIssue, type Timeline } from '@reelsmith/schema';
import type { SourceToFrameAt } from '../domain/camera-view.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import { captionBlockTop } from '../domain/caption-placement.js';
import { baselineRange, cueBaselineY, type BaselineRule } from '../domain/cue-placement.js';
import type { ScheduledCue } from '../domain/cue-schedule.js';
import type { FaceSample } from '../domain/face-path.js';
import type { FrameLayout } from '../domain/frame-layout.js';
import type { CueAnchorRule } from '../domain/slot-baseline.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { readFaceSamples } from './face-track.js';

/**
 * How far each placed cue moves down (or up, when negative) on this canvas, in frame pixels,
 * from the face track (cue-placement.ts). Cues of slots without placement never move, and the
 * face track is not even read then. Without a face track every cue keeps the template's place
 * and the render warns once; it never fails.
 */
export interface CueAnchorInput {
  readonly cues: readonly { readonly key: string; readonly schedule: ScheduledCue }[];
  readonly rules: readonly CueAnchorRule[];
  readonly timeline: Timeline;
  /** Face-track points → frame pixels, the way the footage was cut (camera-view.ts). */
  readonly toFrame: SourceToFrameAt;
  readonly layout: FrameLayout;
  readonly look: CaptionLook;
  /** False when the reel has no captions: only the safe box bounds the word below. */
  readonly captions: boolean;
  readonly faceTracks: FaceTrackSource;
  readonly faceTrackPath?: string;
}

export interface CueAnchors {
  /** Cue key → vertical shift in whole frame pixels; absent keys stay where designed. */
  readonly shifts: ReadonlyMap<string, number>;
  readonly issues: readonly PlanIssue[];
}

function noFace(problem: string): PlanIssue {
  return {
    severity: 'warning',
    code: 'CUE_PLACEMENT_NO_FACE',
    path: 'style.slots',
    message: `${problem} The style's words keep the template's height, where the speaker may hide them.`,
    hint: 'Analyze the clip again with face tracking.',
  };
}

/** The rule on this canvas: design pixels scaled, the range from the safe box and captions. */
function frameRule(input: CueAnchorInput, rule: CueAnchorRule) {
  const { layout, look } = input;
  const scale = layout.designScale;
  const range = baselineRange({
    safeBox: layout.safeBox,
    frameHeight: layout.size.height,
    ascentPx: rule.ascentPx * scale,
    ...(input.captions ? { captionTopPx: captionBlockTop(look) } : {}),
    gapPx: look.padPx,
  });
  const sourceToRow = (y: number, sourceMs: number) => input.toFrame({ x: 0, y }, sourceMs)?.y;
  const placed: BaselineRule = { overlapPx: rule.overlapPx * scale, range, sourceToRow };
  return { placed, designedY: layout.designDest.y + rule.baselineY * scale };
}

function shiftsFor(input: CueAnchorInput, samples: readonly FaceSample[]): Map<string, number> {
  const shifts = new Map<string, number>();
  const toOutput = (ms: number) => toOutputMs(input.timeline, ms);
  for (const rule of input.rules) {
    const { placed, designedY } = frameRule(input, rule);
    for (const cue of input.cues.filter((item) => item.schedule.slot === rule.slot)) {
      const { visibleFromMs: fromMs, visibleToMs: toMs } = cue.schedule;
      const y = cueBaselineY({ samples, fromMs, toMs, toOutputMs: toOutput }, placed);
      const shift = y === undefined ? 0 : Math.round(y - designedY);
      if (shift !== 0) shifts.set(cue.key, shift);
    }
  }
  return shifts;
}

export async function anchorCues(input: CueAnchorInput): Promise<CueAnchors> {
  if (input.rules.length === 0) return { shifts: new Map(), issues: [] };
  const track = await readFaceSamples(input.faceTracks, input.faceTrackPath);
  if ('problem' in track) return { shifts: new Map(), issues: [noFace(track.problem)] };
  return { shifts: shiftsFor(input, track.samples), issues: [] };
}
