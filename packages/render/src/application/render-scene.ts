import {
  canvasSize,
  engineError,
  err,
  ok,
  toOutputMs,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type FrameRate,
  type PlanIssue,
  type Result,
  type TimeRange,
} from '@reelsmith/schema';
import type { CaptionHiddenRanges } from '../domain/caption-hidden.js';
import { sourceToFrameAt, type SourceToFrameAt } from '../domain/camera-view.js';
import { captionLookFor, type CaptionDesign, type CaptionLook } from '../domain/caption-paint.js';
import { faceSpan, keepCaptionsOffFace, type FaceSpan } from '../domain/caption-placement.js';
import { frameLayout, type FrameLayout } from '../domain/frame-layout.js';
import type { Rect, Size } from '../domain/geometry.js';
import type { ImageDecoder } from '../ports/image-decoder.port.js';
import type { ImageSource } from '../ports/display-list-painter.port.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import { setUpBrollScene, type BrollSceneSetup } from './broll-scene.js';
import { setUpCamera, type CameraRig } from './camera-setup.js';
import { anchorCues } from './cue-anchors.js';
import { readFaceSamples } from './face-track.js';
import type { PassVisuals } from './frame-passes.js';
import { hookEndOf } from './hook-overlaps.js';
import { setUpHookScene, type HookPlacer } from './hook-scene.js';
import type { PreparedRender } from './prepare-render.js';
import { placeSpeakers } from './speaker-setup.js';
import {
  sequenceWindows,
  setUpStages,
  stagedToFrame,
  wideWindows,
  type ScheduledStage,
} from './stage-setup.js';
import { stageFace } from '../domain/stage-face.js';
import { setUpSplits, type SplitCandidate } from './split-setup.js';
import { holdSplitsForHook, setUpVisuals, withBeats } from './visual-setup.js';
import { setUpEmojis, type ScheduledEmoji } from './emoji-setup.js';
import type { EmojiFrameFn, EmojiPopSpec } from '../ports/emoji-frames.port.js';

/**
 * Everything about one render that depends on its canvas: the frame layout and caption look,
 * the camera rig and the scheduled visuals, plus their warnings.
 */
export interface RenderScene {
  readonly canvas: Canvas;
  readonly layout: FrameLayout;
  readonly look: CaptionLook;
  readonly camera: CameraRig;
  readonly visuals: PassVisuals | undefined;
  /** Split visuals' times and aims; the row is set once the captions are laid out. */
  readonly splits: readonly SplitCandidate[];
  /** Cue key → vertical move in frame pixels for slots placed from the head (cue-anchors.ts). */
  readonly cueShifts: ReadonlyMap<string, number>;
  /**
   * Output ms where no caption draws and captionEvents are trimmed (decision 0013: captions hide
   * while the hook card is on). Empty draws captions as before.
   */
  readonly captionHiddenRanges: CaptionHiddenRanges;
  /** Moves the hook card once its line count is known (hook-scene.ts); absent: no hook. */
  readonly hookPlacer?: HookPlacer | undefined;
  /** The plan's B-roll on the output timeline (decision 0014); nothing scheduled without it. */
  readonly broll: BrollSceneSetup;
  /** Emoji pops on the timeline with the face boxes they keep clear of; empty draws none. */
  readonly emojis: readonly ScheduledEmoji[];
  /** The plan's stages on the output timeline; empty draws none. */
  readonly stages: readonly ScheduledStage[];
  /** Output ms where a wide picture stands on white: captions there go on a dark pill. */
  readonly whiteWindows: readonly TimeRange[];
  readonly issues: readonly PlanIssue[];
}

export interface SceneDeps {
  readonly captionDesign: CaptionDesign;
  readonly faceTracks: FaceTrackSource;
  readonly visualFrames?: VisualFrameFn;
  readonly images?: ImageSource;
  /** Decodes B-roll pictures; the B-roll passes use it. */
  readonly imageDecoder?: ImageDecoder;
  /** @reelsmith/viz's emoji pop template; without it emoji pops are skipped with a warning. */
  readonly emojiFrames?: EmojiFrameFn;
}

export interface SceneRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly canvas?: Canvas;
  readonly faceTrackPath?: string;
  /** Encode's auto-reframe crops per output frame (`FrameSource.crops`); absent: centre crop. */
  readonly framing?: { readonly crops: readonly Rect[]; readonly rate: FrameRate };
  /** Emoji pops to draw (viz's pickEmojiPops); absent or empty draws none. */
  readonly emojis?: readonly EmojiPopSpec[];
  /** Output ms of the music's beats (RenderRequest.beatsMs). */
  readonly beatsMs?: readonly number[];
  /** "caption": pops sit at the end of their word's caption line; absent: above the captions. */
  readonly emojiPlacement?: 'caption';
}

const NO_IMAGES: ImageSource = { image: () => undefined };

/** The request's canvas (the plan's first when unnamed); it must be one the plan lists. */
export function chooseCanvas(req: SceneRequest): Result<Canvas, EngineError> {
  const canvas = req.canvas ?? req.plan.canvases[0];
  if (canvas !== undefined && req.plan.canvases.includes(canvas)) return ok(canvas);
  return err(
    engineError(
      'CANVAS_NOT_IN_PLAN',
      `The render asked for canvas "${canvas ?? ''}", which the plan does not list.`,
      `Render one of: ${req.plan.canvases.join(', ')}.`,
    ),
  );
}

/** Face-track points → frame pixels, through the reframe crops when encode moved the crop. */
function faceToFrame(req: SceneRequest, prepared: PreparedRender, frame: Size): SourceToFrameAt {
  const { width, height } = req.analysis.media;
  const { framing } = req;
  if (framing === undefined) return sourceToFrameAt({ source: { width, height }, frame });
  const toOutput = (ms: number) => toOutputMs(prepared.timeline, ms);
  const crops = { list: framing.crops, rate: framing.rate, toOutputMs: toOutput };
  return sourceToFrameAt({ source: { width, height }, frame, crops });
}

/**
 * Where the face sits on this canvas, to keep captions off it. Only off 9:16, whose output stays
 * as in Phase 1 (a portrait clip is shown whole there, so its face sits above the captions).
 * Without a readable face track it is unknown and the captions keep the style's place, the
 * bottom of the canvas safe box, as on 9:16; the camera pass reports a missing track.
 */
async function captionFace(
  deps: SceneDeps,
  req: SceneRequest & { readonly canvas: Canvas },
  toFrame: SourceToFrameAt,
): Promise<FaceSpan | undefined> {
  if (req.canvas === '9:16' || req.faceTrackPath === undefined) return undefined;
  const track = await readFaceSamples(deps.faceTracks, req.faceTrackPath);
  return 'problem' in track ? undefined : faceSpan(track.samples, toFrame);
}

interface SceneVisuals {
  readonly visuals: PassVisuals | undefined;
  readonly splits: readonly SplitCandidate[];
  readonly issues: PlanIssue[];
}

/** The data visuals scheduled and placed clear of the speaker; undefined draws none. */
async function sceneVisuals(
  deps: SceneDeps,
  req: SceneRequest,
  context: { prepared: PreparedRender; size: Size; toFrame: SourceToFrameAt },
): Promise<SceneVisuals> {
  const { size, toFrame } = context;
  const { timeline, cues } = context.prepared;
  // The hook wins the opening: a split in its time starts after it (decision 0013).
  const all = withBeats(setUpVisuals(req.plan, timeline, deps.visualFrames), req.beatsMs);
  const scheduled = holdSplitsForHook(all, hookEndOf(cues));
  const track = {
    faceTracks: deps.faceTracks,
    ...(req.faceTrackPath === undefined ? {} : { faceTrackPath: req.faceTrackPath }),
  };
  const speakers = await placeSpeakers({
    visuals: scheduled.visuals,
    frame: size,
    toFrame,
    ...track,
  });
  const split = await setUpSplits({ visuals: speakers.visuals, frame: size, ...track });
  const issues = [...scheduled.issues, ...speakers.issues, ...split.issues];
  const frames = deps.visualFrames;
  if (frames === undefined || speakers.visuals.length === 0) {
    return { visuals: undefined, splits: [], issues };
  }
  const images = deps.images ?? NO_IMAGES;
  const visuals = { frames, images, size, scheduled: speakers.visuals };
  return { visuals, splits: split.splits, issues };
}

/** Moves the cues of slots placed from the head (cue-anchors.ts). */
function placeCues(
  deps: SceneDeps,
  req: SceneRequest,
  context: {
    prepared: PreparedRender;
    layout: FrameLayout;
    look: CaptionLook;
    toFrame: SourceToFrameAt;
  },
) {
  const { prepared } = context;
  return anchorCues({
    cues: prepared.cues,
    rules: prepared.anchorRules,
    timeline: prepared.timeline,
    toFrame: context.toFrame,
    layout: context.layout,
    look: context.look,
    captions: prepared.captionUnits.length > 0,
    faceTracks: deps.faceTracks,
    ...(req.faceTrackPath === undefined ? {} : { faceTrackPath: req.faceTrackPath }),
  });
}

/** The hook card's caption hiding and placement (hook-scene.ts). */
function hookScene(
  deps: SceneDeps,
  req: SceneRequest,
  context: {
    prepared: PreparedRender;
    layout: FrameLayout;
    look: CaptionLook;
    toFrame: SourceToFrameAt;
  },
) {
  const { cues, timeline, designSize, captionUnits } = context.prepared;
  return setUpHookScene({
    cues,
    timeline,
    designSize,
    layout: context.layout,
    look: context.look,
    captions: captionUnits.length > 0,
    coverCrop: req.plan.canvases.includes('9:16'),
    toFrame: context.toFrame,
    faceTracks: deps.faceTracks,
    ...(req.faceTrackPath === undefined ? {} : { faceTrackPath: req.faceTrackPath }),
  });
}

/** The plan's B-roll scheduled, with the speaker's place where a layout needs it (0014). */
function brollScene(
  deps: SceneDeps,
  req: SceneRequest,
  context: { prepared: PreparedRender; size: Size; toFrame: SourceToFrameAt },
): Promise<BrollSceneSetup> {
  return setUpBrollScene({
    plan: req.plan,
    prepared: context.prepared,
    frame: context.size,
    toFrame: context.toFrame,
    faceTracks: deps.faceTracks,
    ...(req.faceTrackPath === undefined ? {} : { faceTrackPath: req.faceTrackPath }),
  });
}

const EMOJIS_UNAVAILABLE: PlanIssue = {
  severity: 'warning',
  code: 'EMOJIS_UNAVAILABLE',
  path: 'emojis',
  message: 'Emoji pops were skipped: no emoji template is installed.',
};

/** The emoji pops placed on the timeline, after the hook decided where captions hide. */
async function sceneEmojis(
  deps: SceneDeps,
  req: SceneRequest,
  context: {
    prepared: PreparedRender;
    size: Size;
    toFrame: SourceToFrameAt;
    hidden: CaptionHiddenRanges;
  },
): Promise<{ emojis: readonly ScheduledEmoji[]; issues: readonly PlanIssue[] }> {
  const pops = req.emojis ?? [];
  if (pops.length === 0) return { emojis: [], issues: [] };
  if (deps.emojiFrames === undefined) return { emojis: [], issues: [EMOJIS_UNAVAILABLE] };
  return setUpEmojis({
    pops,
    timeline: context.prepared.timeline,
    hidden: context.hidden,
    frame: context.size,
    toFrame: context.toFrame,
    faceTracks: deps.faceTracks,
    ...(req.faceTrackPath === undefined ? {} : { faceTrackPath: req.faceTrackPath }),
  });
}

function sceneCamera(
  deps: SceneDeps,
  req: SceneRequest,
  at: { prepared: PreparedRender; size: Size },
) {
  return setUpCamera({
    plan: req.plan,
    analysis: req.analysis,
    timeline: at.prepared.timeline,
    frame: at.size,
    faceTracks: deps.faceTracks,
    ...(req.faceTrackPath === undefined ? {} : { faceTrackPath: req.faceTrackPath }),
  });
}

/** The stages, and face points moved onto them for the visuals laid out clear of the speaker. */
async function stageScene(
  deps: SceneDeps,
  req: SceneRequest,
  at: { prepared: PreparedRender; size: Size; toFrame: SourceToFrameAt },
) {
  const { plan } = req;
  const timeline = at.prepared.timeline;
  const white = wideWindows(plan, timeline);
  if ((plan.stages ?? []).length === 0) return { stages: [], onStage: at.toFrame, white };
  const track = await readFaceSamples(deps.faceTracks, req.faceTrackPath);
  const face = 'problem' in track ? undefined : stageFace(track.samples, at.toFrame);
  const stages = setUpStages(plan, timeline, { size: at.size, face });
  const onStage = stagedToFrame(at.toFrame, { stages, timeline, size: at.size });
  return { stages, onStage, white };
}

export async function setUpScene(
  deps: SceneDeps,
  req: SceneRequest & { readonly canvas: Canvas },
  prepared: PreparedRender,
): Promise<RenderScene> {
  const size = canvasSize(req.canvas);
  const layout = frameLayout(size, prepared.designSize);
  const camera = await sceneCamera(deps, req, { prepared, size });
  const toFrame = faceToFrame(req, prepared, size);
  const { stages, onStage, white } = await stageScene(deps, req, { prepared, size, toFrame });
  const visuals = await sceneVisuals(deps, req, { prepared, size, toFrame: onStage });
  const face = await captionFace(deps, req, toFrame);
  const look = keepCaptionsOffFace(captionLookFor(layout, deps.captionDesign), face);
  const anchors = await placeCues(deps, req, { prepared, layout, look, toFrame });
  const hook = await hookScene(deps, req, { prepared, layout, look, toFrame });
  const broll = await brollScene(deps, req, { prepared, size, toFrame });
  const hidden = hook.captionHiddenRanges;
  const emojis = await sceneEmojis(deps, req, { prepared, size, toFrame, hidden });
  return {
    canvas: req.canvas,
    layout,
    look,
    camera: camera.rig,
    visuals: visuals.visuals,
    splits: visuals.splits,
    cueShifts: anchors.shifts,
    captionHiddenRanges: hook.captionHiddenRanges,
    hookPlacer: hook.placer,
    broll,
    emojis: emojis.emojis,
    stages,
    whiteWindows: [...white, ...sequenceWindows(broll.scheduled)],
    issues: [...camera.issues, ...visuals.issues, ...anchors.issues, ...emojis.issues],
  };
}
