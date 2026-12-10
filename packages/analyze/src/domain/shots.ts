import type { FaceBox, FaceTrack } from '@reelsmith/schema';
import { z } from 'zod';

/** Written next to the analysis as `<analysisDir>/shots.json`; keyframes go in `keyframes/`. */
export const SHOTS_FILE = 'shots.json';
export const KEYFRAMES_DIR = 'keyframes';
/** Bump when shot or keyframe rules change: an older shots.json is then made again. */
export const SHOTS_VERSION = 1;
/** scdet score (0–100) at or above which a frame starts a new shot (ffmpeg's default). */
export const SCENE_THRESHOLD = 10;
/** Shorter shots are flashes or fades; they join the shot before. */
const MIN_SHOT_MS = 800;
/** A long shot (a talking head) still gets a keyframe at least this often. */
const KEYFRAME_EVERY_MS = 10_000;

const KeyframeSchema = z.strictObject({
  atMs: z.number().int().nonnegative(),
  path: z.string().min(1),
  /** The main face's area as a fraction of the frame, when the face track saw one. */
  face: z.number().min(0).max(1).optional(),
});

const ShotSchema = z.strictObject({
  index: z.number().int().nonnegative(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().positive(),
  keyframes: z.array(KeyframeSchema).min(1),
  /** From a SceneDescriber when one is wired; otherwise the user's agent describes keyframes. */
  description: z.string().min(1).optional(),
});

export const ShotsFileSchema = z.strictObject({
  version: z.literal(SHOTS_VERSION),
  durationMs: z.number().int().positive(),
  shots: z.array(ShotSchema).min(1),
});

export type Keyframe = z.infer<typeof KeyframeSchema>;
export type Shot = z.infer<typeof ShotSchema>;
export type ShotsFile = z.infer<typeof ShotsFileSchema>;

export interface ShotSpan {
  readonly startMs: number;
  readonly endMs: number;
}

const TIME_LINE = /^lavfi\.scd\.time=([0-9.]+)\s*$/u;

/** Scene-change times (ms) from `scdet=sc_pass=1,metadata=mode=print` output. */
export function parseSceneChanges(text: string): number[] {
  return text
    .split(/\r?\n/u)
    .map((line) => TIME_LINE.exec(line.trim())?.[1])
    .filter((value): value is string => value !== undefined)
    .map((value) => Math.round(Number.parseFloat(value) * 1000))
    .filter((ms) => Number.isFinite(ms) && ms > 0)
    .sort((a, b) => a - b);
}

/** Cut times → shots covering [0, durationMs]; a shot under MIN_SHOT_MS joins the one before. */
export function buildShotSpans(changesMs: readonly number[], durationMs: number): ShotSpan[] {
  const spans: ShotSpan[] = [];
  let start = 0;
  for (const at of changesMs) {
    if (at - start >= MIN_SHOT_MS && durationMs - at >= MIN_SHOT_MS) {
      spans.push({ startMs: start, endMs: at });
      start = at;
    }
  }
  spans.push({ startMs: start, endMs: durationMs });
  return spans;
}

type FaceSample = FaceTrack['samples'][number];

/** Bigger and more central faces score higher; 0 without a face. */
function faceScore(box: FaceBox | undefined): number {
  if (box === undefined) return 0;
  const dx = box.x + box.w / 2 - 0.5;
  const dy = box.y + box.h / 2 - 0.4;
  return box.w * box.h * (1 - Math.min(1, Math.hypot(dx, dy)));
}

/** The best face sample inside a window, or its middle when no sample there saw a face. */
function keyframeIn(span: ShotSpan, samples: readonly FaceSample[]): Omit<Keyframe, 'path'> {
  const inset = (span.endMs - span.startMs) * 0.15;
  const inside = samples.filter(
    (s) => s.box !== undefined && s.atMs >= span.startMs + inset && s.atMs <= span.endMs - inset,
  );
  const best = inside.reduce<FaceSample | undefined>(
    (top, s) => (top === undefined || faceScore(s.box) > faceScore(top.box) ? s : top),
    undefined,
  );
  if (best?.box === undefined) return { atMs: Math.round((span.startMs + span.endMs) / 2) };
  return {
    atMs: Math.round(best.atMs),
    face: Math.min(1, Math.round(best.box.w * best.box.h * 1000) / 1000),
  };
}

/** One keyframe per KEYFRAME_EVERY_MS window of a shot, each at its best face. */
export function keyframeTimes(
  span: ShotSpan,
  samples: readonly FaceSample[] = [],
): Omit<Keyframe, 'path'>[] {
  const count = Math.max(1, Math.ceil((span.endMs - span.startMs) / KEYFRAME_EVERY_MS));
  const step = (span.endMs - span.startMs) / count;
  return Array.from({ length: count }, (_, i) =>
    keyframeIn({ startMs: span.startMs + i * step, endMs: span.startMs + (i + 1) * step }, samples),
  );
}

/** The keyframe with the biggest central face across shots (a cover), else the first. */
export function bestFaceKeyframe(shots: readonly Shot[], within: ShotSpan): Keyframe | undefined {
  const frames = shots
    .flatMap((shot) => shot.keyframes)
    .filter((k) => k.atMs >= within.startMs && k.atMs < within.endMs);
  return frames.reduce<Keyframe | undefined>(
    (top, k) => (top === undefined || (k.face ?? 0) > (top.face ?? 0) ? k : top),
    undefined,
  );
}
