import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import { REEL_SIZE } from './cover-fit.js';
import type { AudioFacts, ProbeFacts, VideoFacts } from './probe-facts.js';
import { frameToMs, SAMPLE_RATE } from './rational.js';

export interface ExpectedOutput {
  readonly frameRate: FrameRate;
  readonly frameCount: number;
}

export interface VerifiedOutput {
  readonly frameCount: number;
  readonly videoMs: number;
  readonly audioMs: number;
}

/** Off-by-one at the very end is normal (encoder flush); more means frames were lost. */
const FRAME_TOLERANCE = 1;

function videoProblems(video: VideoFacts, expected: ExpectedOutput): string[] {
  const problems: string[] = [];
  if (video.codec !== 'h264') problems.push(`video codec is ${video.codec}, expected h264`);
  if (video.width !== REEL_SIZE.width || video.height !== REEL_SIZE.height) {
    problems.push(`video is ${String(video.width)}×${String(video.height)}, expected 1080×1920`);
  }
  if (video.pixFmt !== 'yuv420p')
    problems.push(`pixel format is ${video.pixFmt}, expected yuv420p`);
  const frames = video.frameCount;
  if (frames === undefined || Math.abs(frames - expected.frameCount) > FRAME_TOLERANCE) {
    problems.push(`video has ${String(frames)} frames, expected ${String(expected.frameCount)}`);
  }
  return problems;
}

function audioProblems(audio: AudioFacts | undefined, videoMs: number, frameMs: number): string[] {
  if (audio === undefined) return ['no audio stream'];
  const problems: string[] = [];
  if (audio.codec !== 'aac') problems.push(`audio codec is ${audio.codec}, expected AAC`);
  if (audio.sampleRate !== SAMPLE_RATE) {
    problems.push(`audio is ${String(audio.sampleRate)} Hz, expected 48000 Hz`);
  }
  if (audio.channels !== 2)
    problems.push(`audio has ${String(audio.channels)} channels, expected 2`);
  const audioMs = audio.durationMs ?? 0;
  if (Math.abs(audioMs - videoMs) > frameMs) {
    problems.push(`audio lasts ${String(audioMs)} ms but video ${String(videoMs)} ms`);
  }
  return problems;
}

const invalid = (problems: readonly string[]): EngineError =>
  engineError(
    'OUTPUT_INVALID',
    `The encoded reel failed its checks: ${problems.join('; ')}.`,
    'Render again; if it repeats, report it with the clip details.',
  );

/**
 * Checks a freshly encoded `.part` file before it is renamed into place: H.264 1080×1920
 * 4:2:0, the expected frame count (±1), 48 kHz stereo AAC, audio and video lengths within
 * one frame of each other.
 */
export function verifyOutput(
  facts: ProbeFacts,
  expected: ExpectedOutput,
): Result<VerifiedOutput, EngineError> {
  const { video } = facts;
  if (video === undefined) return err(invalid(['no video stream']));
  const frameMs = frameToMs(1, expected.frameRate);
  const videoMs = video.durationMs ?? facts.durationMs;
  const problems = [
    ...videoProblems(video, expected),
    ...audioProblems(facts.audio, videoMs, frameMs),
  ];
  if (problems.length > 0) return err(invalid(problems));
  return ok({
    frameCount: video.frameCount ?? expected.frameCount,
    videoMs,
    audioMs: facts.audio?.durationMs ?? 0,
  });
}
