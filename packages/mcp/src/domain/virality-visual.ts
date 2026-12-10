import type { FaceBox, TimeRange } from '@reelsmith/schema';
import type { FaceSample, VisualSignals } from './clip-signals.js';
import type { PartResult } from './virality-parts.js';

/** Configurable thresholds, measured on interviews and talks (source frame fractions). */
export const VISUAL_POINTS = {
  /** Face area of the frame for a close shot and for a far one. */
  closeArea: 0.04,
  farArea: 0.015,
  /** Face centre travel per second (frame widths) that reads as movement, not detector jitter. */
  movingPerSecond: 0.1,
  /** Share of the part from the face when the face is known; the rest is from the cuts. */
  faceShare: 0.6,
} as const;

function cutPoints(perMinute: number): number {
  if (perMinute === 0) return 55;
  if (perMinute < 3) return 70;
  if (perMinute < 10) return 85;
  return perMinute < 30 ? 90 : 70;
}

interface FaceFacts {
  readonly presence: number;
  readonly area: number;
  readonly travel: number;
}

const centre = (b: FaceBox) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

function faceFacts(samples: readonly FaceSample[], span: TimeRange): FaceFacts | undefined {
  const inside = samples.filter((s) => s.atMs >= span.startMs && s.atMs < span.endMs);
  const boxes = inside.flatMap((s) => (s.box === undefined ? [] : [s.box]));
  if (inside.length === 0) return undefined;
  let travel = 0;
  for (let i = 1; i < boxes.length; i++) {
    const [a, b] = [centre(boxes[i - 1] as FaceBox), centre(boxes[i] as FaceBox)];
    travel += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const area = boxes.reduce((sum, b) => sum + b.w * b.h, 0) / Math.max(1, boxes.length);
  const seconds = (span.endMs - span.startMs) / 1000;
  return { presence: boxes.length / inside.length, area, travel: travel / seconds };
}

function sizeWord(area: number): string {
  if (area >= VISUAL_POINTS.closeArea) return 'close';
  return area >= VISUAL_POINTS.farArea ? 'medium' : 'small';
}

function facePoints(f: FaceFacts): number {
  const shown = Math.max(0, Math.min(1, (f.presence - 0.3) / 0.6));
  const sizes: Readonly<Record<string, number>> = { close: 15, medium: 5, small: -5 };
  const size = f.presence === 0 ? 0 : (sizes[sizeWord(f.area)] ?? 0);
  return 30 + 50 * shown + size + (f.travel >= VISUAL_POINTS.movingPerSecond ? 5 : 0);
}

function faceReason(f: FaceFacts): string {
  if (f.presence === 0) return 'no face on screen';
  const moving = f.travel >= VISUAL_POINTS.movingPerSecond ? 'moving' : 'steady';
  const pct = (f.area * 100).toFixed(1);
  return `face on screen ${(f.presence * 100).toFixed(0)} %, ${sizeWord(f.area)} (${pct} % of frame), ${moving}`;
}

function cutsReason(cuts: number, perMinute: number): string {
  if (cuts === 0) return 'one shot, no cuts';
  return `${String(cuts)} cut${cuts === 1 ? '' : 's'} (${perMinute.toFixed(1)}/min)`;
}

/**
 * Visual: how lively the picture is. Cuts per minute from the shot scan, and from the face track
 * how much of the clip shows a face, how big and whether it moves. A missing face track or shot
 * scan is UNKNOWN: the part is scored on what is known, or not at all.
 */
export function visualPart(facts: VisualSignals & TimeRange): PartResult {
  const span = { startMs: facts.startMs, endMs: facts.endMs };
  const face = facts.faces === undefined ? undefined : faceFacts(facts.faces, span);
  const shots = facts.shots === undefined || facts.shots.length === 0 ? undefined : facts.shots;
  const faceText = face === undefined ? 'faces unknown (no face track)' : faceReason(face);
  if (shots === undefined) {
    return face === undefined
      ? { points: undefined, reason: 'not scored: no shot scan or face track' }
      : { points: clampPoints(facePoints(face)), reason: `cuts unknown; ${faceText}` };
  }
  const cuts = shots.filter((s) => s.startMs > span.startMs && s.startMs < span.endMs).length;
  const perMinute = cuts / ((span.endMs - span.startMs) / 60_000);
  const share = VISUAL_POINTS.faceShare;
  const points =
    face === undefined
      ? cutPoints(perMinute)
      : (1 - share) * cutPoints(perMinute) + share * facePoints(face);
  return { points: clampPoints(points), reason: `${cutsReason(cuts, perMinute)}; ${faceText}` };
}

const clampPoints = (points: number): number => Math.max(0, Math.min(100, Math.round(points)));
