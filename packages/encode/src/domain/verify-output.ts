import {
  engineError,
  err,
  ok,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import type { AudioFacts, ProbeFacts, VideoFacts } from './probe-facts.js';
import { frameToMs, SAMPLE_RATE } from './rational.js';

export interface ExpectedOutput {
  readonly frameRate: FrameRate;
  readonly frameCount: number;
  /** The canvas size the reel was encoded at. */
  readonly size: CanvasSize;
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
  const { width, height } = expected.size;
  if (video.width !== width || video.height !== height) {
    const actual = `${String(video.width)}×${String(video.height)}`;
    problems.push(`video is ${actual}, expected ${String(width)}×${String(height)}`);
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
 * Checks a freshly encoded `.part` file before it is renamed into place: H.264 4:2:0 at the
 * canvas size, the expected frame count (±1), 48 kHz stereo AAC, audio and video lengths
 * within one frame of each other.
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

/**
 * Checks a freshly encoded overlay `.part`: ProRes with an alpha plane (`yuva…`) at the canvas
 * size and the reel's frame count (±1), no sound needed.
 */
export function verifyOverlay(
  facts: ProbeFacts,
  expected: ExpectedOutput,
): Result<void, EngineError> {
  const { video } = facts;
  if (video === undefined) return err(invalid(['no video stream']));
  const problems: string[] = [];
  if (video.codec !== 'prores') problems.push(`video codec is ${video.codec}, expected prores`);
  if (!video.pixFmt.startsWith('yuva')) problems.push(`pixel format ${video.pixFmt} has no alpha`);
  const { width, height } = expected.size;
  if (video.width !== width || video.height !== height) {
    problems.push(
      `video is ${String(video.width)}×${String(video.height)}, expected ${String(width)}×${String(height)}`,
    );
  }
  const frames = video.frameCount;
  if (frames === undefined || Math.abs(frames - expected.frameCount) > FRAME_TOLERANCE) {
    problems.push(`video has ${String(frames)} frames, expected ${String(expected.frameCount)}`);
  }
  return problems.length > 0 ? err(invalid(problems)) : ok(undefined);
}
