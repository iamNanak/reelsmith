import { listTemplates } from '@reelsmith/viz';
import {
  resolveAnchor,
  toOutputMs,
  type EditPlan,
  type BrollItem,
  type TimeRange,
  type Timeline,
  type Visual,
} from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';
import type { SourceToFrameAt } from '../domain/camera-view.js';
import type { FrameView, Rect, Size } from '../domain/geometry.js';
import {
  nearestPicture,
  stageDest,
  stageHeadTop,
  stagePlace,
  stagePoint,
  stageView,
  type StageFace,
  stageWindows,
  type StagePicture,
  type StagePlace,
} from '../domain/stage-layout.js';

/** A stage on the output timeline: when, where the speaker stands, and the view that puts them there. */
export interface ScheduledStage {
  readonly id: string;
  readonly window: TimeRange;
  readonly place: StagePlace;
  /** Where the whole camera frame lands on the canvas. */
  readonly dest: Rect;
  readonly view: FrameView;
  /** The top of the speaker's head, frame pixels: captions go above it. Unknown without a face. */
  readonly headTopY?: number;
  /** `white` (default): plain white; `broll` and `speaker` are the opt-in blurs. */
  readonly backdrop: 'white' | 'broll' | 'speaker';
}

/** The plan's stages whose words are kept, in time order, each with its place and view. */
export function setUpStages(
  plan: EditPlan,
  timeline: Timeline,
  at: { readonly size: Size; readonly face?: StageFace | undefined },
): ScheduledStage[] {
  const { size, face } = at;
  const kept = (plan.stages ?? []).flatMap((stage) => {
    const words = resolveAnchor(timeline, stage.anchor);
    return words === undefined ? [] : [{ stage, words }];
  });
  kept.sort((a, b) => a.words.startMs - b.words.startMs);
  const windows = stageWindows(kept.map((k) => k.words));
  return kept.map(({ stage }, k) => {
    const place = stagePlace(stage.speaker, k);
    const dest = stageDest(place, size, face);
    const headTopY = stageHeadTop(dest, size, face);
    return {
      id: stage.id,
      window: windows[k] ?? { startMs: 0, endMs: 0 },
      place,
      dest,
      view: stageView(dest, size),
      ...(headTopY === undefined ? {} : { headTopY }),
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

/** Speaker placement reads the face this far around a visual's words (speaker-setup.ts). */
const NEAR_STAGE_MS = 1_000;

const nearStage = (stages: readonly ScheduledStage[], atMs: number) =>
  stages.some(
    (s) => s.window.startMs - NEAR_STAGE_MS <= atMs && atMs < s.window.endMs + NEAR_STAGE_MS,
  );

/**
 * Face-track points → frame pixels with the speaker moved onto the stage on screen, so visuals
 * on a stage are laid out clear of where the speaker really is. Points just outside a stage are
 * left out (undefined): the full-size face there would leave a stage card no room.
 */
export function stagedToFrame(
  toFrame: SourceToFrameAt,
  at: { stages: readonly ScheduledStage[]; timeline: Timeline; size: Size },
): SourceToFrameAt {
  if (at.stages.length === 0) return toFrame;
  return (point, sourceMs) => {
    const p = toFrame(point, sourceMs);
    const out = toOutputMs(at.timeline, sourceMs);
    if (p === undefined || out === undefined) return p;
    const stage = stageAt(at.stages, out);
    if (stage === undefined) return nearStage(at.stages, out) ? undefined : p;
    return stagePoint({ dest: stage.dest, size: at.size }, p);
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

/** viz motion: a visual enters this early and holds this long after its last word. */
const VISUAL_LEAD_MS = 200;
const VISUAL_HOLD_MS = 800;

/** Templates viz draws full-screen on its plain white stage page (the math stage). */
const STAGE_TEMPLATES = new Set(
  listTemplates()
    .filter((t) => t.stage === true)
    .map((t) => t.id),
);

/** A visual standing on a white page: a wide picture, or a stage template full-screen. */
function onWhite(visual: Visual): boolean {
  if (visual.template === 'photo') return visual.data['frame'] === 'wide';
  return visual.layout === 'full-screen' && STAGE_TEMPLATES.has(visual.template);
}

/** Output windows of the visuals on a white page (wide pictures, the math stage). */
export function wideWindows(plan: EditPlan, timeline: Timeline): TimeRange[] {
  return (plan.visuals ?? []).flatMap((visual) => {
    if (!onWhite(visual)) return [];
    const words = resolveAnchor(timeline, visual.anchor);
    if (words === undefined) return [];
    const startMs = Math.max(0, words.startMs - VISUAL_LEAD_MS);
    return [{ startMs, endMs: words.endMs + VISUAL_HOLD_MS }];
  });
}

/** Output windows of B-roll picture sequences, shown one at a time on a white page. */
export function sequenceWindows(
  broll: readonly { readonly item: BrollItem; readonly startMs: number; readonly endMs: number }[],
): TimeRange[] {
  return broll
    .filter((b) => b.item.layout === 'sequence')
    .map((b) => ({ startMs: b.startMs, endMs: b.endMs }));
}
