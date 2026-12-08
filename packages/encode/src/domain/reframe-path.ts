import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import { coverFit, type Size } from './cover-fit.js';
import type { CropPath, CropPoint } from './crop-path.js';
import { centreAt, facePath, type FacePath, type FaceSample } from './face-centres.js';
import { followCrop, type FrameRun } from './follow-crop.js';
import type { FrameSpanPlan } from './frame-spans.js';
import { frameToMs } from './rational.js';

/**
 * Auto-reframe: where the canvas-size crop sits on the cover-fitted frame, per output frame,
 * so the main face stays in shot on a narrower (or shorter) canvas. Pure and deterministic:
 * the same face track and cuts always give the same path. Undefined means "keep the centre
 * crop": no face was ever seen, or the canvas already shows the whole frame on both axes.
 */
export interface ReframeSpec {
  readonly samples: readonly FaceSample[];
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
  /** Display size of the source (after rotation): what the face boxes are fractions of. */
  readonly display: Size;
  readonly size: CanvasSize;
}

/** Dead zone half-size as a fraction of the crop: the face may drift this far before a move. */
const DEAD_ZONE = 0.1;
/** Big moves ease over half a second (400–600 ms brief). */
const EASE_MS = 500;
/** The face must stay out of the dead zone this long, so a detector blip never moves the crop. */
const CONFIRM_MS = 250;
/** In the last shot a move shorter than this is dropped rather than snapped. */
const MIN_EASE_MS = 250;
/** Where the face centre sits vertically in a crop that can move up and down (eyes high). */
const FACE_HEIGHT = 0.4;

interface OutputFrame {
  readonly sourceFrame: number;
  readonly ms: number;
}

/** Every kept output frame (held tail frames included) with its source frame and time. */
function outputFrames(plan: FrameSpanPlan, rate: FrameRate): OutputFrame[] {
  return plan.spans.flatMap((span) =>
    Array.from({ length: span.endFrame - span.startFrame }, (_, k) => ({
      sourceFrame: span.startFrame + k,
      ms: frameToMs(span.startFrame + k, rate),
    })),
  );
}

function cutBefore(
  frames: readonly OutputFrame[],
  k: number,
  shotStartsMs: readonly number[],
): boolean {
  const a = frames[k - 1];
  const b = frames[k];
  if (a === undefined || b === undefined) return false;
  if (b.sourceFrame !== a.sourceFrame + 1) return true;
  return shotStartsMs.some((ms) => a.ms < ms && ms <= b.ms);
}

/** Stretches with no cut inside: split at the plan's cuts and at shot changes in the clip. */
function frameRuns(frames: readonly OutputFrame[], shotStartsMs: readonly number[]): FrameRun[] {
  const runs: FrameRun[] = [];
  let start = 0;
  for (let k = 1; k <= frames.length; k += 1) {
    if (k < frames.length && !cutBefore(frames, k, shotStartsMs)) continue;
    runs.push({ start, end: k });
    start = k;
  }
  return runs;
}

const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value));

function wantedAt(face: { x: number; y: number }, geo: { scaled: Size; size: Size }): CropPoint {
  const { scaled, size } = geo;
  return {
    x: clamp(face.x * scaled.width - size.width / 2, scaled.width - size.width),
    y: clamp(face.y * scaled.height - size.height * FACE_HEIGHT, scaled.height - size.height),
  };
}

function framesOf(ms: number, rate: FrameRate): number {
  return Math.max(1, Math.round((ms * rate.num) / (rate.den * 1000)));
}

function follow(spec: ReframeSpec, face: FacePath, scaled: Size) {
  const frames = outputFrames(spec.plan, spec.rate);
  return followCrop({
    wanted: frames.map(({ ms }) => wantedAt(centreAt(face, ms), { scaled, size: spec.size })),
    runs: frameRuns(frames, face.shotStartsMs),
    limit: { x: scaled.width - spec.size.width, y: scaled.height - spec.size.height },
    zone: { x: spec.size.width * DEAD_ZONE, y: spec.size.height * DEAD_ZONE },
    timing: {
      ease: framesOf(EASE_MS, spec.rate),
      confirm: framesOf(CONFIRM_MS, spec.rate),
      minEase: framesOf(MIN_EASE_MS, spec.rate),
    },
  });
}

/** True when the canvas shows only part of the cover-fitted frame, so a crop has a place. */
export function cropsFrame(display: Size, size: CanvasSize): boolean {
  const fit = coverFit(display, size);
  return fit.scaleWidth > size.width || fit.scaleHeight > size.height;
}

export function reframePath(spec: ReframeSpec): CropPath | undefined {
  if (!cropsFrame(spec.display, spec.size)) return undefined;
  const fit = coverFit(spec.display, spec.size);
  const scaled = { width: fit.scaleWidth, height: fit.scaleHeight };
  const face = facePath(spec.samples);
  if (face.centres.length === 0) return undefined;
  return { scaled, ...follow(spec, face, scaled) };
}
