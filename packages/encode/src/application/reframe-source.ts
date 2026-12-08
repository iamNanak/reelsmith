import { FaceTrackSchema, type CanvasSize, type EditPlan, type FrameRate } from '@reelsmith/schema';
import type { Size } from '../domain/cover-fit.js';
import { cropAt, type CropPath } from '../domain/crop-path.js';
import type { FaceSample } from '../domain/face-centres.js';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import { cropsFrame, reframePath } from '../domain/reframe-path.js';
import type { SourceWarning } from '../domain/source-warnings.js';
import type { FaceTrackReader } from '../ports/face-track-reader.port.js';

/** The plan's `reframe`: `face` (the default, auto-reframe) or `center` (fixed centre crop). */
export type ReframeMode = NonNullable<EditPlan['reframe']>;

export interface ReframeRequest {
  readonly reader: FaceTrackReader | undefined;
  readonly faceTrackPath?: string;
  /** Absent → `face`, as before the field existed. */
  readonly reframe?: ReframeMode;
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
  readonly display: Size;
  readonly size: CanvasSize;
}

/** The crop path to follow (undefined → the centre crop) and why it fell back, if it did. */
export interface ReframeOutcome {
  readonly path?: CropPath;
  readonly warning?: SourceWarning;
}

function noFaceTrack(detail: string): SourceWarning {
  return {
    code: 'REFRAME_NO_FACE_TRACK',
    message: `${detail} The reel uses the centre crop instead of following the speaker.`,
  };
}

/** The face samples to follow, or why there are none. */
async function readSamples(
  reader: FaceTrackReader,
  path: string | undefined,
): Promise<readonly FaceSample[] | string> {
  if (path === undefined) return 'The analysis has no face track.';
  const raw = await reader.read(path);
  if (!raw.ok) return 'The face track could not be read.';
  const track = FaceTrackSchema.safeParse(raw.value);
  return track.success ? track.data.samples : 'The face track is not valid.';
}

/**
 * The auto-reframe path for this render. No path (the plain centre crop) when the plan asks for
 * `center`, the canvas already shows the whole frame, or encode was set up without a face-track
 * reader (ReelDeps.faceTracks: never reframe); in `face` mode a missing, unreadable or
 * invalid face track, or one that never saw a face, also gives the centre crop, with a
 * REFRAME_NO_FACE_TRACK warning. Never fails the render.
 */
export async function resolveReframe(req: ReframeRequest): Promise<ReframeOutcome> {
  const { reader } = req;
  if (req.reframe === 'center' || reader === undefined || !cropsFrame(req.display, req.size)) {
    return {};
  }
  const samples = await readSamples(reader, req.faceTrackPath);
  if (typeof samples === 'string') return { warning: noFaceTrack(samples) };
  const path = reframePath({
    samples,
    plan: req.plan,
    rate: req.rate,
    display: req.display,
    size: req.size,
  });
  if (path === undefined) return { warning: noFaceTrack('The face track never found a face.') };
  return { path };
}

/**
 * Where output frame `index` was cut from, for render's camera (0003 frame ports): the display
 * frame scaled to `width`×`height`, cropped at (`x`, `y`). Absent without a reframe path.
 */
export interface FrameCrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function frameCrop(path: CropPath | undefined, index: number): FrameCrop | undefined {
  if (path === undefined) return undefined;
  return { ...cropAt(path, index), ...path.scaled };
}

/** Every output frame's crop, index for index, as the frames carry them; undefined without a path. */
export function frameCrops(path: CropPath | undefined, count: number): FrameCrop[] | undefined {
  if (path === undefined) return undefined;
  return Array.from({ length: count }, (_, index) => ({ ...cropAt(path, index), ...path.scaled }));
}
