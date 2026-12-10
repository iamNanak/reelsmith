import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { engineError, err, ok, type TimeRange } from '@reelsmith/schema';
import { parseProbe } from '../domain/probe.js';
import { stillArgs } from '../domain/still-args.js';
import type { AudioExtractor, MediaProbe, Still, StillExtractor } from '../ports/media.port.js';
import type { ProcessRunner } from '@reelsmith/platform';
import { FFMPEG_INSTALL, isFile, toolError } from './tool-error.js';

export interface FfmpegDeps {
  readonly runner: ProcessRunner;
  /** Absolute paths from findBinary; plain names fall back to PATH. */
  readonly ffprobe?: string;
  readonly ffmpeg?: string;
}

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
    async extract({ input, output, range, signal }) {
      if (!(await isFile(input))) {
        return notFound(input);
      }
      await mkdir(dirname(output), { recursive: true });
      const args = audioArgs({ input, output, ...(range === undefined ? {} : { range }) });
      const run = await runner.run({ file: ffmpeg, args }, signal ? { signal } : {});
      return run.ok
        ? ok(undefined)
        : err(toolError(run.error, ffmpegContext('ffmpeg', 'ffmpeg could not extract the audio.')));
    },
  };
}

/**
 * 16 kHz mono s16 WAV. With a range (a chunk of a long source): input seeking, and gaps in the
 * audio timestamps filled with silence, so WAV time stays source time (a concatenated or
 * dropped-frame recording otherwise loses seconds: measured 5 s within one 10-minute chunk).
 */
export function audioArgs(req: { input: string; output: string; range?: TimeRange }): string[] {
  const { range } = req;
  const seek =
    range === undefined
      ? []
      : ['-ss', secondsOf(range.startMs), '-t', secondsOf(range.endMs - range.startMs)];
  const fill = range === undefined ? [] : ['-af', 'aresample=async=1:first_pts=0'];
  return [
    ...['-nostdin', '-v', 'error', '-y', ...seek, '-i', req.input, '-map', '0:a:0', '-vn'],
    ...[...fill, '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', req.output],
  ];
}

const secondsOf = (ms: number): string => (ms / 1000).toFixed(3);

/**
 * One upright JPEG (ffmpeg autorotates) per time, at most 720 px wide. The clip is probed
 * once per call, so every still reads its own colour tags (stillArgs) instead of ffmpeg's guess.
 */
export function createFfmpegStillExtractor(deps: FfmpegDeps): StillExtractor {
  const { runner, ffmpeg = 'ffmpeg' } = deps;
  const probe = createFfprobeMediaProbe(deps);
  return {
    async extract({ input, atMs, outDir, signal }) {
      const facts = await probe.probe({ path: input, ...(signal ? { signal } : {}) });
      if (!facts.ok) return facts;
      await mkdir(outDir, { recursive: true });
      const stills: Still[] = [];
      for (const at of atMs) {
        const path = join(outDir, `still-${String(at)}.jpg`);
        const args = stillArgs({ input, atMs: at, output: path, colour: facts.value.streamColour });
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
