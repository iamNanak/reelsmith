import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { engineError, err, ok } from '@reelsmith/schema';
import { parseProbe } from '../domain/probe.js';
import type { AudioExtractor, MediaProbe, Still, StillExtractor } from '../ports/media.port.js';
import type { ProcessRunner } from '../ports/process.port.js';
import { FFMPEG_INSTALL, isFile, toolError } from './tool-error.js';

export interface FfmpegDeps {
  readonly runner: ProcessRunner;
  /** Absolute paths from findBinary; plain names fall back to PATH. */
  readonly ffprobe?: string;
  readonly ffmpeg?: string;
}

const STILL_MAX_WIDTH = 720;

function notFound(path: string) {
  return err(engineError('CLIP_NOT_FOUND', `No file at ${path}.`, 'Check the path and try again.'));
}

const ffmpegContext = (tool: string, exitMessage: string) => ({
  tool,
  install: FFMPEG_INSTALL,
  exitCode: 'INPUT_CORRUPT',
  exitMessage,
});

/** ffprobe → ProbeFacts. */
export function createFfprobeMediaProbe({ runner, ffprobe = 'ffprobe' }: FfmpegDeps): MediaProbe {
  return {
    async probe({ path, signal }) {
      if (!(await isFile(path))) {
        return notFound(path);
      }
      const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path];
      const run = await runner.run({ file: ffprobe, args }, signal ? { signal } : {});
      if (!run.ok) {
        return err(
          toolError(run.error, ffmpegContext('ffprobe', 'ffprobe could not read the clip.')),
        );
      }
      try {
        return parseProbe(JSON.parse(new TextDecoder().decode(run.value.stdout)));
      } catch {
        return err(engineError('INPUT_CORRUPT', 'ffprobe returned output that is not JSON.'));
      }
    },
  };
}

/** First audio stream → 16 kHz mono s16 WAV (what whisper.cpp reads). */
export function createFfmpegAudioExtractor({
  runner,
  ffmpeg = 'ffmpeg',
}: FfmpegDeps): AudioExtractor {
  return {
    async extract({ input, output, signal }) {
      if (!(await isFile(input))) {
        return notFound(input);
      }
      await mkdir(dirname(output), { recursive: true });
      const args = ['-nostdin', '-v', 'error', '-y', '-i', input, '-map', '0:a:0', '-vn'];
      args.push('-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', output);
      const run = await runner.run({ file: ffmpeg, args }, signal ? { signal } : {});
      return run.ok
        ? ok(undefined)
        : err(toolError(run.error, ffmpegContext('ffmpeg', 'ffmpeg could not extract the audio.')));
    },
  };
}

/** One upright JPEG (ffmpeg autorotates) per time, at most 720 px wide. */
export function createFfmpegStillExtractor({
  runner,
  ffmpeg = 'ffmpeg',
}: FfmpegDeps): StillExtractor {
  return {
    async extract({ input, atMs, outDir, signal }) {
      if (!(await isFile(input))) {
        return notFound(input);
      }
      await mkdir(outDir, { recursive: true });
      const stills: Still[] = [];
      for (const at of atMs) {
        const path = join(outDir, `still-${String(at)}.jpg`);
        const args = ['-nostdin', '-v', 'error', '-y', '-ss', (at / 1000).toFixed(3), '-i', input];
        args.push(
          '-map',
          '0:v:0',
          '-frames:v',
          '1',
          '-vf',
          `scale='min(${String(STILL_MAX_WIDTH)},iw)':-2`,
        );
        args.push('-q:v', '3', path);
        const run = await runner.run({ file: ffmpeg, args }, signal ? { signal } : {});
        if (!run.ok) {
          return err(
            toolError(run.error, ffmpegContext('ffmpeg', 'ffmpeg could not grab a still.')),
          );
        }
        stills.push({ atMs: at, path });
      }
      return ok(stills);
    },
  };
}
