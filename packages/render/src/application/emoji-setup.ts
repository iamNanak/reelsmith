import type { PlanIssue, Timeline } from '@reelsmith/schema';
import type { SourceToFrameAt } from '../domain/camera-view.js';
import { captionHiddenAt, type CaptionHiddenRanges } from '../domain/caption-hidden.js';
import type { Rect, Size } from '../domain/geometry.js';
import { speakerFigure } from '../domain/speaker-boxes.js';
import type { EmojiPopSpec } from '../ports/emoji-frames.port.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { readFaceSamples } from './face-track.js';

/** A pop on the output timeline, with when it must be gone and where the face is meanwhile. */
export interface ScheduledEmoji {
  readonly pop: EmojiPopSpec;
  readonly exitByMs?: number;
  readonly faceBox?: Rect;
  /** The face without hair room: eyes and mouth. */
  readonly faceCore?: Rect;
  /** The caption page on screen when it pops; absent: the whole caption band. */
  readonly captionBox?: Rect;
  /** Placement "caption" only: the caption line holding the pop's word; the emoji sits at its end. */
  readonly beside?: Rect;
}

export interface EmojiSetupInput {
  readonly pops: readonly EmojiPopSpec[];
  readonly timeline: Timeline;
  /** Output ms where captions are hidden (the hook card): no pop there either. */
  readonly hidden: CaptionHiddenRanges;
  readonly frame: Size;
  readonly toFrame: SourceToFrameAt;
  readonly faceTracks: FaceTrackSource;
  readonly faceTrackPath?: string;
}

export interface EmojiSetup {
  readonly emojis: readonly ScheduledEmoji[];
  readonly issues: readonly PlanIssue[];
}

/** Source ms the face is checked over: the pop's word and a little after it. */
const LOOK_AHEAD_MS = 1400;

function noFace(problem: string): PlanIssue {
  return {
    severity: 'warning',
    code: 'EMOJI_FACE_UNKNOWN',
    path: 'emojis',
    message: `${problem} Emoji pops keep their usual place above the captions, where they may touch the face.`,
    hint: 'Analyze the clip again with face tracking.',
  };
}

/**
 * Puts the pops on the timeline: drops those whose word was cut or that land while captions
 * are hidden, gives each the next pop's start as its exit, and the speaker's head from the
 * face track so viz keeps the emoji off the face.
 */
export async function setUpEmojis(input: EmojiSetupInput): Promise<EmojiSetup> {
  const words = new Map(input.timeline.words.map((word) => [word.i, word]));
  const kept = [...input.pops]
    .filter((pop) => words.has(pop.word) && !captionHiddenAt(input.hidden, pop.atMs))
    .sort((a, b) => a.atMs - b.atMs);
  if (kept.length === 0) return { emojis: [], issues: [] };
  const read = await readFaceSamples(input.faceTracks, input.faceTrackPath);
  const emojis = kept.map((pop, i) => {
    const next = kept[i + 1];
    const word = words.get(pop.word);
    const exit = next === undefined ? {} : { exitByMs: next.atMs };
    if ('problem' in read || word === undefined) return { pop, ...exit };
    const range = { startMs: word.source.startMs, endMs: word.source.startMs + LOOK_AHEAD_MS };
    const { head, face } = speakerFigure({
      samples: read.samples,
      range,
      toFrame: input.toFrame,
      frame: input.frame,
    });
    return {
      pop,
      ...exit,
      ...(head === undefined ? {} : { faceBox: head }),
      ...(face === undefined ? {} : { faceCore: face }),
    };
  });
  return { emojis, issues: 'problem' in read ? [noFace(read.problem)] : [] };
}
