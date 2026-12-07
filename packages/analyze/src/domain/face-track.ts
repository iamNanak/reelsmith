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

/**
 * The face pass decodes once into a stacked frame: on top the 256 square for the long-range
 * model (twice `letterboxFor`, so a box fraction means the same in both), below it a 256x128
 * strip whose left half is the 128 square for short range, scaled by ffmpeg exactly as before
 * long range existed. Short-range detections stay what they were (P2-13 golden check).
 */
export const FACE_DECODE_SIDE = FACE_INPUT_SIDE * 2;
export const FACE_FRAME_BYTES = FACE_DECODE_SIDE * (FACE_DECODE_SIDE + FACE_INPUT_SIDE) * 3;

function letterboxChain(box: Letterbox, side: number, factor: number): string {
  const scale = `scale=${String(box.width * factor)}:${String(box.height * factor)}:flags=bilinear`;
  const at = `${String(box.left * factor)}:${String(box.top * factor)}`;
  return `${scale},pad=${String(side)}:${String(side)}:${at}:black`;
}

/** ffmpeg: first video stream, upright, sampled at 10 fps, as stacked RGB24 (see above). */
export function faceDecodeArgs({ input, display, durationMs }: FaceDecodeInput): string[] {
  const box = letterboxFor(display);
  const long = letterboxChain(box, FACE_DECODE_SIDE, 2);
  const short = `${letterboxChain(box, FACE_INPUT_SIDE, 1)},pad=${String(FACE_DECODE_SIDE)}:${String(FACE_INPUT_SIDE)}:0:0:black`;
  const graph = `fps=${String(FACE_SAMPLE_FPS)},split[a][b];[a]${long}[l];[b]${short}[s];[l][s]vstack`;
  return [
    ...['-v', 'error', '-nostdin', '-i', input, '-map', '0:v:0'],
    ...['-vf', graph],
    ...['-frames:v', String(faceSampleCount(durationMs))],
    ...['-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'],
  ];
}

/** Splits a stacked face frame into the 256 long-range square and the 128 short-range square. */
export function splitFaceFrame(frame: Uint8Array): { long: Uint8Array; short: Uint8Array } {
  const row = FACE_DECODE_SIDE * 3;
  const longBytes = FACE_DECODE_SIDE * row;
  const short = new Uint8Array(FACE_INPUT_SIDE * FACE_INPUT_SIDE * 3);
  for (let y = 0; y < FACE_INPUT_SIDE; y += 1) {
    const from = longBytes + y * row;
    short.set(frame.subarray(from, from + FACE_INPUT_SIDE * 3), y * FACE_INPUT_SIDE * 3);
  }
  return { long: frame.subarray(0, longBytes), short };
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
