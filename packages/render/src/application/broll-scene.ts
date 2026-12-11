import type { EditPlan, PlanIssue, TimeRange, Timeline } from '@reelsmith/schema';
import type { SourceToFrameAt } from '../domain/camera-view.js';
import { scheduleBroll, type ScheduledBroll } from '../domain/broll-schedule.js';
import { smoothFacePath } from '../domain/face-path.js';
import type { Rect, Size } from '../domain/geometry.js';
import { speakerBoxes } from '../domain/speaker-boxes.js';
import { medianAim } from '../domain/split-band.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { readFaceSamples } from './face-track.js';
import { hookEndOf } from './hook-overlaps.js';
import type { PreparedRender } from './prepare-render.js';

/**
 * The B-roll of one render before the captions are laid out (decision 0014): when each picture
 * is on screen, and where the speaker is for the layouts that care. An overlay left on `auto`
 * keeps clear of the speaker's boxes; a split aims its speaker half at the median face.
 */
export interface BrollSceneSetup {
  readonly scheduled: readonly ScheduledBroll[];
  /** Overlay `auto` only: the speaker's boxes in frame pixels while it shows, by B-roll id. */
  readonly speakers: ReadonlyMap<string, readonly Rect[]>;
  /** Splits only: where the speaker half aims, as fractions of the source frame, by B-roll id. */
  readonly aims: ReadonlyMap<string, { x: number; y: number }>;
  readonly issues: readonly PlanIssue[];
}

export interface BrollSceneInput {
  readonly plan: EditPlan;
  readonly prepared: PreparedRender;
  readonly frame: Size;
  /** Face-track points → frame pixels, the way the footage was cut (camera-view.ts). */
  readonly toFrame: SourceToFrameAt;
  readonly faceTracks: FaceTrackSource;
  readonly faceTrackPath?: string;
}

const CENTRE = { x: 0.5, y: 0.5 };

/** The source ms of the B-roll's kept words. */
function wordsSource(timeline: Timeline, item: ScheduledBroll['item']): TimeRange | undefined {
  const { startWord, endWord } = item.anchor;
  const inside = timeline.words.filter((word) => word.i >= startWord && word.i <= endWord);
  const first = inside[0];
  const last = inside.at(-1);
  if (first === undefined || last === undefined) return undefined;
  return { startMs: first.source.startMs, endMs: last.source.endMs };
}

function faceMissing(problem: string): PlanIssue {
  return {
    severity: 'warning',
    code: 'FACE_TRACK_MISSING',
    path: 'broll',
    message: `${problem} Overlays on auto keep the upper place, and split B-roll shows the middle of the frame.`,
    hint: 'Analyze the clip again with face tracking.',
  };
}

const isAutoOverlay = (s: ScheduledBroll) =>
  s.item.layout === 'overlay' && (s.item.position ?? 'auto') === 'auto';
const isSplit = (s: ScheduledBroll) =>
  s.item.layout === 'split-top' || s.item.layout === 'split-bottom' || s.item.layout === 'sandwich';

/** Speaker boxes and aims from the face track; read only when a B-roll needs one. */
async function placeAroundFace(
  input: BrollSceneInput,
  scheduled: readonly ScheduledBroll[],
): Promise<Omit<BrollSceneSetup, 'scheduled'>> {
  const speakers = new Map<string, readonly Rect[]>();
  const aims = new Map<string, { x: number; y: number }>();
  const needy = scheduled.filter((s) => isAutoOverlay(s) || isSplit(s));
  if (needy.length === 0) return { speakers, aims, issues: [] };
  const track = await readFaceSamples(input.faceTracks, input.faceTrackPath);
  if ('problem' in track) {
    for (const s of needy.filter(isSplit)) aims.set(s.item.id, CENTRE);
    return { speakers, aims, issues: [faceMissing(track.problem)] };
  }
  const path = smoothFacePath(track.samples);
  const { toFrame, frame } = input;
  for (const s of needy) {
    const range = wordsSource(input.prepared.timeline, s.item);
    if (isSplit(s)) aims.set(s.item.id, range === undefined ? CENTRE : medianAim(path, range));
    else if (range !== undefined) {
      speakers.set(s.item.id, speakerBoxes({ samples: track.samples, range, toFrame, frame }));
    }
  }
  return { speakers, aims, issues: [] };
}

/** Schedules the plan's B-roll on the output timeline and finds the speaker where needed. */
export async function setUpBrollScene(input: BrollSceneInput): Promise<BrollSceneSetup> {
  const { prepared } = input;
  const { scheduled } = scheduleBroll({
    items: input.plan.broll ?? [],
    timeline: prepared.timeline,
    hookEndMs: hookEndOf(prepared.cues),
    style: prepared.brollStyle,
  });
  const around = await placeAroundFace(input, scheduled);
  return { scheduled, ...around };
}
