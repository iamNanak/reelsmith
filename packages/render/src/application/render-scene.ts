import {
  canvasSize,
  engineError,
  err,
  FaceTrackSchema,
  ok,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { captionLookFor, type CaptionDesign, type CaptionLook } from '../domain/caption-paint.js';
import { faceSpan, keepCaptionsOffFace, type FaceSpan } from '../domain/caption-placement.js';
import { frameLayout, type FrameLayout } from '../domain/frame-layout.js';
import type { Size } from '../domain/geometry.js';
import type { ImageSource } from '../ports/display-list-painter.port.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import { setUpCamera, type CameraRig } from './camera-setup.js';
import type { PassVisuals } from './frame-passes.js';
import type { PreparedRender } from './prepare-render.js';
import { placeSpeakers } from './speaker-setup.js';
import { setUpVisuals } from './visual-setup.js';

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
  readonly issues: readonly PlanIssue[];
}

export interface SceneDeps {
  readonly captionDesign: CaptionDesign;
  readonly faceTracks: FaceTrackSource;
  readonly visualFrames?: VisualFrameFn;
  readonly images?: ImageSource;
}

export interface SceneRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly canvas?: Canvas;
  readonly faceTrackPath?: string;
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

/**
 * Where the face sits on this canvas, to keep captions off it. Only off 9:16, whose output stays
 * as in Phase 1 (a portrait clip is shown whole there, so its face sits above the captions).
 * Without a readable face track it is unknown and the captions keep the style's place, the
 * bottom of the canvas safe box, as on 9:16; the camera pass reports a missing track.
 */
async function captionFace(
  deps: SceneDeps,
  req: SceneRequest & { readonly canvas: Canvas },
  frame: Size,
): Promise<FaceSpan | undefined> {
  if (req.canvas === '9:16' || req.faceTrackPath === undefined) return undefined;
  const raw = await deps.faceTracks.read(req.faceTrackPath);
  const track = raw.ok ? FaceTrackSchema.safeParse(raw.value) : undefined;
  if (track?.success !== true) return undefined;
  const boxes = track.data.samples.flatMap((sample) =>
    sample.box === undefined ? [] : [sample.box],
  );
  const { width, height } = req.analysis.media;
  return faceSpan(boxes, { source: { width, height }, frame });
}

export async function setUpScene(
  deps: SceneDeps,
  req: SceneRequest & { readonly canvas: Canvas },
  prepared: PreparedRender,
): Promise<RenderScene> {
  const size = canvasSize(req.canvas);
  const layout = frameLayout(size, prepared.designSize);
  const camera = await setUpCamera({
    plan: req.plan,
    analysis: req.analysis,
    timeline: prepared.timeline,
    frame: size,
    faceTracks: deps.faceTracks,
    ...(req.faceTrackPath === undefined ? {} : { faceTrackPath: req.faceTrackPath }),
  });
  const scheduled = setUpVisuals(req.plan, prepared.timeline, deps.visualFrames);
  const speakers = await placeSpeakers({
    visuals: scheduled.visuals,
    analysis: req.analysis,
    frame: size,
    faceTracks: deps.faceTracks,
    ...(req.faceTrackPath === undefined ? {} : { faceTrackPath: req.faceTrackPath }),
  });
  const visuals = { visuals: speakers.visuals, issues: [...scheduled.issues, ...speakers.issues] };
  const frames = deps.visualFrames;
  const face = await captionFace(deps, req, size);
  return {
    canvas: req.canvas,
    layout,
    look: keepCaptionsOffFace(captionLookFor(layout, deps.captionDesign), face),
    camera: camera.rig,
    visuals:
      frames === undefined || visuals.visuals.length === 0
        ? undefined
        : { frames, images: deps.images ?? NO_IMAGES, size, scheduled: visuals.visuals },
    issues: [...camera.issues, ...visuals.issues],
  };
}
