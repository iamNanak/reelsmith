import { FACE_TRACK_VERSION, type FaceBox, type FaceTrack } from '@reelsmith/schema';
import { FACE_INPUT_SIDE, type Box } from './blazeface.js';
import type { MaskSize } from './mask-geometry.js';

export const FACE_TRACK_FILE = 'face-track.json';
/** Faces are sampled ten times a second; render smooths between samples. */
const FACE_SAMPLE_FPS = 10;
const SAMPLE_MS = 1000 / FACE_SAMPLE_FPS;

/** Where the upright frame sits inside the 128x128 detector input (keep aspect, centred). */
export interface Letterbox {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
}

export function letterboxFor(display: MaskSize): Letterbox {
  const scale = FACE_INPUT_SIDE / Math.max(display.width, display.height);
  const width = Math.max(1, Math.round(display.width * scale));
  const height = Math.max(1, Math.round(display.height * scale));
  const left = Math.floor((FACE_INPUT_SIDE - width) / 2);
  const top = Math.floor((FACE_INPUT_SIDE - height) / 2);
  return { width, height, left, top };
}

/** Frames the face pass reads: one per sample up to the clip's end. */
export function faceSampleCount(durationMs: number): number {
  return Math.max(1, Math.ceil(durationMs / SAMPLE_MS));
}

export interface FaceDecodeInput {
  readonly input: string;
  readonly display: MaskSize;
  readonly durationMs: number;
}

/** ffmpeg: first video stream, upright, sampled at 10 fps, letterboxed into 128x128 RGB24. */
export function faceDecodeArgs({ input, display, durationMs }: FaceDecodeInput): string[] {
  const box = letterboxFor(display);
  const side = String(FACE_INPUT_SIDE);
  const scale = `scale=${String(box.width)}:${String(box.height)}:flags=bilinear`;
  const pad = `pad=${side}:${side}:${String(box.left)}:${String(box.top)}:black`;
  return [
    ...['-v', 'error', '-nostdin', '-i', input, '-map', '0:v:0'],
    ...['-vf', `fps=${String(FACE_SAMPLE_FPS)},${scale},${pad}`],
    ...['-frames:v', String(faceSampleCount(durationMs))],
    ...['-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'],
  ];
}

/** A detector box (fractions of the 128 square) → fractions of the upright source frame. */
export function toFrameBox(box: Box, letterbox: Letterbox): FaceBox | undefined {
  const left = (box.x * FACE_INPUT_SIDE - letterbox.left) / letterbox.width;
  const top = (box.y * FACE_INPUT_SIDE - letterbox.top) / letterbox.height;
  const right = ((box.x + box.w) * FACE_INPUT_SIDE - letterbox.left) / letterbox.width;
  const bottom = ((box.y + box.h) * FACE_INPUT_SIDE - letterbox.top) / letterbox.height;
  const x = clamp01(left);
  const y = clamp01(top);
  const w = clamp01(right) - x;
  const h = clamp01(bottom) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : undefined;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export interface FaceTrackResult {
  readonly track: FaceTrack;
  /** 'ready' when at least one sample saw a face, 'none' otherwise. */
  readonly status: 'none' | 'ready';
}

/** One sample per decoded frame, at 100 ms steps, never past the clip's end. */
export function buildFaceTrack(
  boxes: readonly (FaceBox | undefined)[],
  durationMs: number,
): FaceTrackResult {
  const samples = boxes.map((box, i) => {
    const atMs = Math.min(Math.round(i * SAMPLE_MS), Math.max(0, Math.floor(durationMs)));
    return box === undefined ? { atMs } : { atMs, box };
  });
  const status = samples.some((sample) => 'box' in sample) ? 'ready' : 'none';
  return { track: { version: FACE_TRACK_VERSION, samples }, status };
}
