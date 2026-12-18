import type { PlanIssue, TimeRange } from '@reelsmith/schema';
import type { SourceToFrameAt } from '../domain/camera-view.js';
import { smoothFacePath, type FacePoint, type FaceSample } from '../domain/face-path.js';
import type { Size } from '../domain/geometry.js';
import { speakerFigure } from '../domain/speaker-boxes.js';
import { medianAim } from '../domain/split-band.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { readFaceSamples } from './face-track.js';
import type { ScheduledVisual } from './visual-setup.js';

/**
 * Tells each lower-plate, behind-speaker, top-card and face-circle visual where the speaker and their face are (from
 * the face track), so viz can lay it out off the face (and from behind the person), plus where
 * a split would aim if it has to fall back to one. Without a face track the visuals keep their
 * usual place and the render warns that the speaker may hide behind-speaker ones.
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

function wordsSource(item: ScheduledVisual): TimeRange | undefined {
  const first = item.words[0];
  const last = item.words.at(-1);
  if (first === undefined || last === undefined) return undefined;
  return { startMs: first.source.startMs, endMs: last.source.endMs };
}

function sourceRange(words: TimeRange): TimeRange {
  return { startMs: Math.max(0, words.startMs - MARGIN_MS), endMs: words.endMs + MARGIN_MS };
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

/** Layouts viz places off the face. */
const PLACED: readonly string[] = ['behind-speaker', 'lower-plate', 'top-card', 'face-circle'];

interface Track {
  readonly samples: readonly FaceSample[];
  readonly path: readonly FacePoint[];
}

function withSpeaker(item: ScheduledVisual, track: Track, input: SpeakerSetupInput) {
  const words = wordsSource(item);
  if (!PLACED.includes(item.visual.layout) || words === undefined) return item;
  const { samples } = track;
  const range = sourceRange(words);
  const { head, body } = speakerFigure({
    samples,
    range,
    toFrame: input.toFrame,
    frame: input.frame,
  });
  if (head === undefined) return item;
  const speakerBoxes = body === undefined ? [head] : [head, body];
  return { ...item, speakerBoxes, faceBox: head, splitAim: medianAim(track.path, words) };
}

export async function placeSpeakers(input: SpeakerSetupInput): Promise<SpeakerSetup> {
  const placed = input.visuals.filter((item) => PLACED.includes(item.visual.layout));
  if (placed.length === 0) return { visuals: input.visuals, issues: [] };
  const read = await readFaceSamples(input.faceTracks, input.faceTrackPath);
  if ('problem' in read) {
    const behind = placed.some((item) => item.visual.layout === 'behind-speaker');
    return { visuals: input.visuals, issues: behind ? [unknownSpeaker(read.problem)] : [] };
  }
  const track = { samples: read.samples, path: smoothFacePath(read.samples) };
  const visuals = input.visuals.map((item) => withSpeaker(item, track, input));
  return { visuals, issues: [] };
}
