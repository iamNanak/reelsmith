import {
  FaceTrackSchema,
  type Analysis,
  type CameraMove,
  type EditPlan,
  type PlanIssue,
  type Timeline,
} from '@reelsmith/schema';
import { cameraAt, cameraWindows, type CameraWindow } from '../domain/camera-schedule.js';
import { cameraView, sourceToFrame } from '../domain/camera-view.js';
import { faceAt, smoothFacePath, type FacePoint } from '../domain/face-path.js';
import type { Rect, Size } from '../domain/geometry.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';

/**
 * The camera pass's set-up: plan.camera.moves on the output timeline, aimed at the smoothed
 * face track or a fixed point. Without a usable face track a `face` move aims at the frame
 * centre and the render reports FACE_TRACK_MISSING.
 */
export interface CameraRig {
  /** The footage rect to show at `outputMs`; undefined means the whole frame. */
  viewAt(outputMs: number): Rect | undefined;
}

export interface CameraSetup {
  readonly rig: CameraRig;
  readonly issues: readonly PlanIssue[];
}

interface CameraInput {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly timeline: Timeline;
  readonly frame: Size;
  readonly faceTrackPath?: string;
  readonly faceTracks: FaceTrackSource;
}

const STILL: CameraRig = { viewAt: () => undefined };

function missing(detail: string): PlanIssue {
  return {
    severity: 'warning',
    code: 'FACE_TRACK_MISSING',
    path: 'camera.moves',
    message: `${detail} Camera moves aimed at the face use the frame centre instead.`,
    hint: 'Analyze the clip again with face tracking to aim moves at the speaker.',
  };
}

async function loadFacePath(input: CameraInput): Promise<{ path: FacePoint[]; issue?: PlanIssue }> {
  if (input.faceTrackPath === undefined) return { path: [], issue: missing('No face track.') };
  const raw = await input.faceTracks.read(input.faceTrackPath);
  if (!raw.ok) return { path: [], issue: missing(raw.error.message) };
  const track = FaceTrackSchema.safeParse(raw.value);
  if (!track.success)
    return { path: [], issue: missing('face-track.json is not a valid face track.') };
  const path = smoothFacePath(track.data.samples);
  return path.length > 0 ? { path } : { path, issue: missing('The face track never saw a face.') };
}

function rig(input: CameraInput, windows: readonly CameraWindow[], face: readonly FacePoint[]) {
  const media = { width: input.analysis.media.width, height: input.analysis.media.height };
  const aim = (move: CameraMove, sourceMs: number) => {
    if (move.target !== 'face') return move.target;
    return face.length > 0 ? faceAt(face, sourceMs) : { x: 0.5, y: 0.5 };
  };
  return {
    viewAt(outputMs: number) {
      const state = cameraAt(windows, outputMs);
      if (state === undefined) return undefined;
      const target = sourceToFrame(aim(state.move, state.sourceMs), media, input.frame);
      return cameraView(input.frame, { scale: state.scale, target });
    },
  };
}

export async function setUpCamera(input: CameraInput): Promise<CameraSetup> {
  const moves = input.plan.camera?.moves ?? [];
  const windows = cameraWindows(moves, input.timeline);
  if (windows.length === 0) return { rig: STILL, issues: [] };
  const aimsAtFace = windows.some((window) => window.move.target === 'face');
  const face = aimsAtFace ? await loadFacePath(input) : { path: [] };
  const issues = face.issue === undefined ? [] : [face.issue];
  return { rig: rig(input, windows, face.path), issues };
}
