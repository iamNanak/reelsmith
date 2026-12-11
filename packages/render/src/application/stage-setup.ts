import {
  resolveAnchor,
  toOutputMs,
  type EditPlan,
  type TimeRange,
  type Timeline,
} from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';
import type { SourceToFrameAt } from '../domain/camera-view.js';
import type { FrameView, Size } from '../domain/geometry.js';
import {
  nearestPicture,
  stagePlace,
  stagePoint,
  stageView,
  stageWindows,
  type StagePicture,
  type StagePlace,
} from '../domain/stage-layout.js';

/** A stage on the output timeline: when, where the speaker stands, and the view that puts them there. */
export interface ScheduledStage {
  readonly id: string;
  readonly window: TimeRange;
  readonly place: StagePlace;
  readonly view: FrameView;
  /** `white` (default): plain white; `broll` and `speaker` are the opt-in blurs. */
  readonly backdrop: 'white' | 'broll' | 'speaker';
}

/** The plan's stages whose words are kept, in time order, each with its place and view. */
export function setUpStages(plan: EditPlan, timeline: Timeline, size: Size): ScheduledStage[] {
  const kept = (plan.stages ?? []).flatMap((stage) => {
    const words = resolveAnchor(timeline, stage.anchor);
    return words === undefined ? [] : [{ stage, words }];
  });
  kept.sort((a, b) => a.words.startMs - b.words.startMs);
  const windows = stageWindows(kept.map((k) => k.words));
  return kept.map(({ stage }, k) => {
    const place = stagePlace(stage.speaker, k);
    return {
      id: stage.id,
      window: windows[k] ?? { startMs: 0, endMs: 0 },
      place,
      view: stageView(place, size),
      backdrop: stage.backdrop ?? 'white',
    };
  });
}

/** The stage on screen at output `atMs`, if any. */
export function stageAt(
  stages: readonly ScheduledStage[],
  atMs: number,
): ScheduledStage | undefined {
  return stages.find((s) => s.window.startMs <= atMs && atMs < s.window.endMs);
}

/**
 * Face-track points → frame pixels with the speaker moved onto the stage on screen, so visuals
 * on a stage are laid out clear of where the speaker really is.
 */
export function stagedToFrame(
  toFrame: SourceToFrameAt,
  at: { stages: readonly ScheduledStage[]; timeline: Timeline; size: Size },
): SourceToFrameAt {
  if (at.stages.length === 0) return toFrame;
  return (point, sourceMs) => {
    const p = toFrame(point, sourceMs);
    const out = toOutputMs(at.timeline, sourceMs);
    const stage = out === undefined ? undefined : stageAt(at.stages, out);
    return p === undefined || stage === undefined ? p : stagePoint(stage.place, at.size, p);
  };
}

const photoPath = (data: Readonly<Record<string, unknown>>) =>
  typeof data['image'] === 'string' ? data['image'] : undefined;

/** Every picture in the reel a stage could blur behind the speaker: image B-roll and photo visuals. */
export function stagePictures(
  plan: EditPlan,
  timeline: Timeline,
  media: BrollMediaMap,
): StagePicture[] {
  const broll = (plan.broll ?? []).flatMap((item) => {
    const found = media[item.id];
    const window = resolveAnchor(timeline, item.anchor);
    if (found?.kind !== 'image' || window === undefined) return [];
    return [{ path: found.path, window }];
  });
  const photos = (plan.visuals ?? []).flatMap((visual) => {
    const path = visual.template === 'photo' ? photoPath(visual.data) : undefined;
    const window = resolveAnchor(timeline, visual.anchor);
    return path === undefined || window === undefined ? [] : [{ path, window }];
  });
  return [...broll, ...photos];
}

/** Each stage's backdrop picture path, by stage id; stages on their own frame have none. */
export function stagePicturePaths(
  stages: readonly ScheduledStage[],
  pictures: readonly StagePicture[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const stage of stages) {
    const path = stage.backdrop === 'broll' ? nearestPicture(stage.window, pictures) : undefined;
    if (path !== undefined) out.set(stage.id, path);
  }
  return out;
}
