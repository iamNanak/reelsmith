import {
  canvasSize,
  engineError,
  err,
  ok,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { captionLookFor, type CaptionDesign, type CaptionLook } from '../domain/caption-paint.js';
import { frameLayout, type FrameLayout } from '../domain/frame-layout.js';
import type { ImageSource } from '../ports/display-list-painter.port.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import { setUpCamera, type CameraRig } from './camera-setup.js';
import type { PassVisuals } from './frame-passes.js';
import type { PreparedRender } from './prepare-render.js';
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
  const visuals = setUpVisuals(req.plan, prepared.timeline, deps.visualFrames);
  const frames = deps.visualFrames;
  return {
    canvas: req.canvas,
    layout,
    look: captionLookFor(layout, deps.captionDesign),
    camera: camera.rig,
    visuals:
      frames === undefined || visuals.visuals.length === 0
        ? undefined
        : { frames, images: deps.images ?? NO_IMAGES, size, scheduled: visuals.visuals },
    issues: [...camera.issues, ...visuals.issues],
  };
}
