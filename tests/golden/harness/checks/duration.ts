// A/V + duration: every stream of the render lasts as long as the timeline, within one frame.
import { err, ok, type Result } from '@reelsmith/schema';
import { z } from 'zod';
import { round, verdict, type CheckResult } from './check-result.js';

export interface StreamDuration {
  readonly type: string;
  readonly durationMs: number;
}

const ProbeSchema = z.object({
  streams: z.array(z.object({ codec_type: z.string(), duration: z.string().optional() })),
});

/** Parses `ffprobe -show_entries stream=codec_type,duration -of json` output. */
export function parseProbeDurations(json: string): Result<StreamDuration[], string> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return err('ffprobe output is not JSON');
  }
  const parsed = ProbeSchema.safeParse(raw);
  if (!parsed.success) return err('ffprobe output has no streams list');
  const streams = parsed.data.streams.map((stream) => ({
    type: stream.codec_type,
    durationMs: round(Number(stream.duration ?? Number.NaN) * 1000, 3),
  }));
  const unknown = streams.find((stream) => !Number.isFinite(stream.durationMs));
  return unknown === undefined ? ok(streams) : err(`the ${unknown.type} stream has no duration`);
}

export interface DurationInput {
  readonly streams: readonly StreamDuration[];
  /** Timeline.durationMs of the plan that was rendered. */
  readonly expectedMs: number;
  readonly fps: number;
}

export function checkDurations({ streams, expectedMs, fps }: DurationInput): CheckResult {
  const frameMs = 1000 / fps;
  const off = streams.filter((stream) => Math.abs(stream.durationMs - expectedMs) > frameMs);
  const problems = [
    ...(streams.some((stream) => stream.type === 'video')
      ? []
      : ['the render has no video stream']),
    ...off.map(
      (stream) =>
        `${stream.type} lasts ${String(round(stream.durationMs, 1))} ms, expected ${String(expectedMs)} ms ±${String(round(frameMs, 1))}`,
    ),
  ];
  const metrics = Object.fromEntries(
    streams.map((stream) => [`${stream.type}DiffMs`, round(stream.durationMs - expectedMs, 1)]),
  );
  const detail =
    problems.length === 0
      ? 'every stream matches the timeline within one frame'
      : problems.join('; ');
  return verdict('duration', { pass: problems.length === 0, detail, metrics });
}

export function probeDurationArgs(file: string): string[] {
  return ['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'json', file];
}
