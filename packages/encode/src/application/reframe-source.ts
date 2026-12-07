import { FaceTrackSchema, type CanvasSize, type FrameRate } from '@reelsmith/schema';
import type { Size } from '../domain/cover-fit.js';
import { cropAt, type CropPath } from '../domain/crop-path.js';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import { reframePath } from '../domain/reframe-path.js';
import type { FaceTrackReader } from '../ports/face-track-reader.port.js';

export interface ReframeRequest {
  readonly reader: FaceTrackReader | undefined;
  readonly faceTrackPath?: string;
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
  readonly display: Size;
  readonly size: CanvasSize;
}

/**
 * The auto-reframe path for this render, or undefined for the plain centre crop: no face track
 * path, no reader, an unreadable or invalid file, a track that never saw a face, or a canvas
 * that already shows the whole frame. Never fails the render.
 */
export async function resolveReframe(req: ReframeRequest): Promise<CropPath | undefined> {
  if (req.reader === undefined || req.faceTrackPath === undefined) return undefined;
  const raw = await req.reader.read(req.faceTrackPath);
  if (!raw.ok) return undefined;
  const track = FaceTrackSchema.safeParse(raw.value);
  if (!track.success) return undefined;
  return reframePath({
    samples: track.data.samples,
    plan: req.plan,
    rate: req.rate,
    display: req.display,
    size: req.size,
  });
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
