import type { ProcessRunner } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { PixelFrame } from '../../domain/broll-qc-pixels.js';
import type { FramePixels, MediaShape } from '../../ports/broll-research.port.js';

export interface FramePixelsOptions {
  readonly runner: ProcessRunner;
  readonly findBinary: (name: string) => Promise<string | undefined>;
}

function missing(name: string): EngineError {
  return engineError(
    'TOOL_MISSING',
    `${name} was not found.`,
    'Install FFmpeg (macOS: brew install ffmpeg) and try again.',
  );
}

interface ProbeStream {
  width?: number;
  height?: number;
  side_data_list?: { rotation?: number }[];
}

interface ProbeJson {
  streams?: ProbeStream[];
  format?: { duration?: string };
}

function rotated(stream: ProbeStream): boolean {
  const turn = stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0;
  return Math.abs(turn) === 90;
}

function shapeOf(json: ProbeJson): MediaShape | undefined {
  const s = json.streams?.[0];
  if (s?.width === undefined || s.height === undefined) return undefined;
  const durationMs = Math.round(Number(json.format?.duration ?? 0) * 1000);
  return rotated(s)
    ? { width: s.height, height: s.width, durationMs }
    : { width: s.width, height: s.height, durationMs };
}

function parse(bytes: Uint8Array): ProbeJson {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as ProbeJson;
  } catch {
    return {};
  }
}

const PROBE_ENTRIES = 'stream=width,height:stream_side_data=rotation:format=duration';

function frameArgs(path: string, atMs: number, width: number): string[] {
  const seek = ['-v', 'error', '-ss', (atMs / 1000).toFixed(3), '-i', path];
  const scale = `scale=${String(width)}:-2,format=rgb24`;
  return [...seek, '-frames:v', '1', '-vf', scale, '-f', 'rawvideo', '-'];
}

const signalOf = (signal?: AbortSignal) => (signal === undefined ? {} : { signal });

async function readOne(
  options: FramePixelsOptions,
  at: { ffmpeg: string; path: string; atMs: number; width: number; signal?: AbortSignal },
): Promise<Result<PixelFrame, EngineError>> {
  const args = frameArgs(at.path, at.atMs, at.width);
  const run = await options.runner.run({ file: at.ffmpeg, args }, signalOf(at.signal));
  const where = `${at.path} at ${String(at.atMs)} ms`;
  if (!run.ok)
    return err(
      engineError(
        'INPUT_CORRUPT',
        `ffmpeg could not read ${where}.`,
        run.error.stderrTail.slice(-300),
      ),
    );
  const rgb = run.value.stdout;
  const height = Math.floor(rgb.length / (at.width * 3));
  if (height === 0)
    return err(
      engineError('INPUT_CORRUPT', `No frame in ${where}.`, 'Pick a window inside the video.'),
    );
  const pixels = rgb.subarray(0, at.width * height * 3);
  return ok({ atMs: at.atMs, width: at.width, height, rgb: pixels });
}

async function probe(
  options: FramePixelsOptions,
  path: string,
  signal?: AbortSignal,
): Promise<Result<MediaShape, EngineError>> {
  const ffprobe = await options.findBinary('ffprobe');
  if (ffprobe === undefined) return err(missing('ffprobe'));
  const args = [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    PROBE_ENTRIES,
    '-of',
    'json',
    path,
  ];
  const run = await options.runner.run({ file: ffprobe, args }, signalOf(signal));
  if (!run.ok)
    return err(
      engineError(
        'CLIP_NOT_FOUND',
        `ffprobe could not open ${path}.`,
        run.error.stderrTail.slice(-300),
      ),
    );
  const shape = shapeOf(parse(run.value.stdout));
  return shape === undefined
    ? err(engineError('INPUT_CORRUPT', `${path} has no video.`))
    : ok(shape);
}

/** Frames and shapes through the user's ffmpeg and ffprobe, one small frame per time. */
export function createFfmpegFramePixels(options: FramePixelsOptions): FramePixels {
  return {
    probe: (path, signal) => probe(options, path, signal),
    read: async (req) => {
      const ffmpeg = await options.findBinary('ffmpeg');
      if (ffmpeg === undefined) return err(missing('ffmpeg'));
      const frames: PixelFrame[] = [];
      for (const atMs of req.atMs) {
        const at = { ffmpeg, path: req.path, atMs, width: req.width };
        const one = await readOne(
          options,
          req.signal === undefined ? at : { ...at, signal: req.signal },
        );
        if (!one.ok) return one;
        frames.push(one.value);
      }
      return ok(frames);
    },
  };
}
