import {
  type Analysis,
  type CameraMove,
  type EditPlan,
  type PlanIssue,
  type Timeline,
} from '@reelsmith/schema';
import {
  accentAt,
  accentWindows,
  toSourceMs,
  type AccentWindow,
} from '../domain/camera-accents.js';
import { cameraAt, cameraWindows, type CameraWindow } from '../domain/camera-schedule.js';
import { cameraView, pictureView, sourceToCrop, sourceToFrame } from '../domain/camera-view.js';
import { faceAt, smoothFacePath, type FacePoint } from '../domain/face-path.js';
import type { FrameView, Size } from '../domain/geometry.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import type { FrameCrop } from '../ports/frame.port.js';
import { readFaceSamples } from './face-track.js';

/**
 * The camera pass's set-up: plan.camera.moves on the output timeline, aimed at the smoothed
 * face track or a fixed point. Without a usable face track a `face` move aims at the frame
 * centre and the render reports FACE_TRACK_MISSING.
 */
export interface CameraRig {
  /**
   * The footage rect to show at `outputMs`; undefined means the whole frame. `crop` is the
   * frame's own crop from encode's auto-reframe, so aim follows the moved crop. Without it
   * (plan `reframe: 'center'`, or `face` with no usable face track) encode cut the centre, and
   * aim goes through the same centre cover-fit (within a pixel of encode's even sizes).
   * A crop with a `picture` (a blur-filled clip) pushes in inside that picture only.
   */
  viewAt(outputMs: number, crop?: FrameCrop): FrameView | undefined;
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
  const track = await readFaceSamples(input.faceTracks, input.faceTrackPath);
  if ('problem' in track) return { path: [], issue: missing(track.problem) };
  return { path: smoothFacePath(track.samples) };
}

/** The camera never zooms past 2× (a 2× punch-in with an accent on top stops there). */
const MAX_SCALE = 2;

interface Schedules {
  readonly windows: readonly CameraWindow[];
  readonly accents: readonly AccentWindow[];
}

/** What the camera does at one instant: the move that aims, its source moment, the scale. */
function stateAt(input: CameraInput, schedules: Schedules, outputMs: number) {
  const base = cameraAt(schedules.windows, outputMs);
  const accent = accentAt(schedules.accents, outputMs);
  if (base === undefined && accent === undefined) return undefined;
  const factor = accent?.factor ?? 1;
  const scale = Math.min(MAX_SCALE, (base?.scale ?? 1) * factor);
  if (base !== undefined) return { move: base.move, sourceMs: base.sourceMs, scale };
  const move = (accent as { move: CameraMove }).move;
  return { move, sourceMs: toSourceMs(input.timeline, outputMs), scale };
}

function rig(input: CameraInput, schedules: Schedules, face: readonly FacePoint[]) {
  const media = { width: input.analysis.media.width, height: input.analysis.media.height };
  const aim = (move: CameraMove, sourceMs: number) => {
    if (move.target !== 'face') return move.target;
    return face.length > 0 ? faceAt(face, sourceMs) : { x: 0.5, y: 0.5 };
  };
  return {
    viewAt(outputMs: number, crop?: FrameCrop) {
      const state = stateAt(input, schedules, outputMs);
      if (state === undefined) return undefined;
      const point = aim(state.move, state.sourceMs);
      const target =
        crop === undefined ? sourceToFrame(point, media, input.frame) : sourceToCrop(point, crop);
      const zoom = { scale: state.scale, target };
      if (crop?.picture !== undefined) return pictureView(input.frame, crop.picture, zoom);
      return cameraView(input.frame, zoom);
    },
  };
}

/** Whether any move would ever aim at the face (an accent inside a base move uses its aim). */
function aimsAtFace(schedules: Schedules): boolean {
  const moves = [...schedules.windows.map((w) => w.move), ...schedules.accents.map((a) => a.move)];
  return moves.some((move) => move.target === 'face');
}

export async function setUpCamera(input: CameraInput): Promise<CameraSetup> {
  const moves = input.plan.camera?.moves ?? [];
  const schedules = {
    windows: cameraWindows(moves, input.timeline),
    accents: accentWindows(moves, input.timeline),
  };
  if (schedules.windows.length === 0 && schedules.accents.length === 0) {
    return { rig: STILL, issues: [] };
  }
  const face = aimsAtFace(schedules) ? await loadFacePath(input) : { path: [] };
  const issues = face.issue === undefined ? [] : [face.issue];
  return { rig: rig(input, schedules, face.path), issues };
}
