import { FaceTrackSchema, type CanvasSize, type EditPlan, type FrameRate } from '@reelsmith/schema';
import type { Size } from '../domain/cover-fit.js';
import { cropAt, type CropPath } from '../domain/crop-path.js';
import type { FaceSample } from '../domain/face-centres.js';
import { fillCrop, type Fill } from '../domain/fill-frame.js';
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
  /** Blur-fill: face boxes → fractions of the band, which is then `display`. */
  readonly mapSamples?: (samples: readonly FaceSample[]) => FaceSample[];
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
    samples: req.mapSamples === undefined ? samples : req.mapSamples(samples),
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
 * frame scaled to `width`×`height`, cropped at (`x`, `y`). Absent without a reframe path or fill.
 */
export interface FrameCrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Blur-fill only: the sharp picture's rect on the canvas, where the camera stays. */
  readonly picture?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

/** How the footage is framed: a moving crop (auto-reframe), a blur-fill, or neither. */
export interface Framing {
  readonly path?: CropPath | undefined;
  readonly fill?: Fill | undefined;
}

/** The per-frame crop function, or undefined when the frame is the plain centre crop. */
function cropOf(framing: Framing): ((index: number) => FrameCrop) | undefined {
  const { fill, path } = framing;
  if (fill !== undefined) return (index) => fillCrop(fill, index);
  if (path === undefined) return undefined;
  return (index) => ({ ...cropAt(path, index), ...path.scaled });
}

export function frameCrop(framing: Framing, index: number): FrameCrop | undefined {
  return cropOf(framing)?.(index);
}

/** Every output frame's crop, index for index, as the frames carry them; undefined without one. */
export function frameCrops(framing: Framing, count: number): FrameCrop[] | undefined {
  const crop = cropOf(framing);
  return crop === undefined ? undefined : Array.from({ length: count }, (_, index) => crop(index));
}
