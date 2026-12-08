import type { PlanIssue, TimeRange } from '@reelsmith/schema';
import type { SourceToFrameAt } from '../domain/camera-view.js';
import type { FaceSample } from '../domain/face-path.js';
import type { Size } from '../domain/geometry.js';
import { speakerBoxes } from '../domain/speaker-boxes.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { readFaceSamples } from './face-track.js';
import type { ScheduledVisual } from './visual-setup.js';

/**
 * Tells each behind-speaker visual where the speaker is (from the face track), so viz can lay
 * it out where the person is not. Without a face track the visuals keep their usual place and
 * the render warns that the speaker may hide them.
 */
export interface SpeakerSetupInput {
  readonly visuals: readonly ScheduledVisual[];
  readonly frame: Size;
  /** Face-track points → frame pixels, the way the footage was cut (camera-view.ts). */
  readonly toFrame: SourceToFrameAt;
  readonly faceTracks: FaceTrackSource;
  readonly faceTrackPath?: string;
}

export interface SpeakerSetup {
  readonly visuals: readonly ScheduledVisual[];
  readonly issues: readonly PlanIssue[];
}

/** A visual shows from a little before its first word to a little after its last. */
const MARGIN_MS = 1000;

function sourceRange(item: ScheduledVisual): TimeRange | undefined {
  const first = item.words[0];
  const last = item.words.at(-1);
  if (first === undefined || last === undefined) return undefined;
  return {
    startMs: Math.max(0, first.source.startMs - MARGIN_MS),
    endMs: last.source.endMs + MARGIN_MS,
  };
}

function unknownSpeaker(problem: string): PlanIssue {
  return {
    severity: 'warning',
    code: 'VISUAL_SPEAKER_UNKNOWN',
    path: 'visuals',
    message: `${problem} Behind-speaker visuals keep their usual place, where the speaker may hide them.`,
    hint: 'Analyze the clip again with face tracking, or use the full-screen or lower-plate layout.',
  };
}

function withSpeaker(
  item: ScheduledVisual,
  samples: readonly FaceSample[],
  input: SpeakerSetupInput,
) {
  const range = sourceRange(item);
  if (item.visual.layout !== 'behind-speaker' || range === undefined) return item;
  const boxes = speakerBoxes({ samples, range, toFrame: input.toFrame, frame: input.frame });
  return boxes.length === 0 ? item : { ...item, speakerBoxes: boxes };
}

export async function placeSpeakers(input: SpeakerSetupInput): Promise<SpeakerSetup> {
  const behind = input.visuals.some((item) => item.visual.layout === 'behind-speaker');
  if (!behind) return { visuals: input.visuals, issues: [] };
  const track = await readFaceSamples(input.faceTracks, input.faceTrackPath);
  if ('problem' in track)
    return { visuals: input.visuals, issues: [unknownSpeaker(track.problem)] };
  const visuals = input.visuals.map((item) => withSpeaker(item, track.samples, input));
  return { visuals, issues: [] };
}
