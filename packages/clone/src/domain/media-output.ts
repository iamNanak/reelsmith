/**
 * Parsers for what FFmpeg prints: ffprobe JSON, per-frame scene scores, raw grey frames and
 * float PCM. Pure: the adapters run the tools, these only read bytes and text.
 */
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { SceneScore } from './cut-detect.js';
import type { GrayFrame } from './text-bands.js';

export interface ReelFacts {
  readonly durationMs: number;
  /** False for audio-only files and files whose only picture is cover art. */
  readonly hasVideo: boolean;
  readonly hasAudio: boolean;
}

interface ProbeStream {
  readonly codec_type?: unknown;
  readonly duration?: unknown;
  readonly disposition?: { readonly attached_pic?: unknown };
}

interface ProbeJson {
  readonly streams?: unknown;
  readonly format?: { readonly duration?: unknown };
}

function seconds(value: unknown): number | undefined {
  const parsed = typeof value === 'string' ? Number.parseFloat(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function streamsOf(json: ProbeJson): ProbeStream[] {
  return Array.isArray(json.streams) ? json.streams.filter(isObject) : [];
}

/** ffprobe `-show_format -show_streams` JSON → ReelFacts. */
export function parseReelFacts(json: unknown): Result<ReelFacts, EngineError> {
  if (!isObject(json)) return err(engineError('INPUT_CORRUPT', 'ffprobe output is not an object.'));
  const probe = json as ProbeJson;
  const streams = streamsOf(probe);
  const video = streams.find(
    (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
  );
  const hasAudio = streams.some((stream) => stream.codec_type === 'audio');
  const duration = seconds(probe.format?.duration) ?? seconds(video?.duration);
  if (duration === undefined) {
    return err(engineError('INPUT_CORRUPT', 'The file has no readable duration.'));
  }
  return ok({ durationMs: Math.round(duration * 1000), hasVideo: video !== undefined, hasAudio });
}

const PTS_TIME = /pts_time:(-?[\d.]+)/;
const SCENE_SCORE = /lavfi\.scene_score=([\d.]+)/;

/** Lines from `metadata=print` after `select='gte(scene,0)'` → one score per frame. */
export function parseSceneScores(text: string): SceneScore[] {
  const scores: SceneScore[] = [];
  let atMs: number | undefined;
  for (const line of text.split('\n')) {
    const time = PTS_TIME.exec(line);
    if (time !== null) {
      atMs = Math.round(Number.parseFloat(time[1] ?? '') * 1000);
      continue;
    }
    const score = SCENE_SCORE.exec(line);
    if (score !== null && atMs !== undefined && Number.isFinite(atMs)) {
      scores.push({ atMs, score: Number.parseFloat(score[1] ?? '0') });
      atMs = undefined;
    }
  }
  return scores;
}

/** Raw `gray` video bytes → whole frames (a trailing partial frame is dropped). */
export function splitGrayFrames(bytes: Uint8Array, width: number, height: number): GrayFrame[] {
  const size = width * height;
  const frames: GrayFrame[] = [];
  for (let start = 0; size > 0 && start + size <= bytes.length; start += size) {
    frames.push({ width, height, pixels: bytes.slice(start, start + size) });
  }
  return frames;
}

/** Little-endian 32-bit float PCM bytes → samples. */
export function decodeF32le(bytes: Uint8Array): Float32Array {
  const count = Math.floor(bytes.length / 4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, count * 4);
  const samples = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    samples[index] = view.getFloat32(index * 4, true);
  }
  return samples;
}
