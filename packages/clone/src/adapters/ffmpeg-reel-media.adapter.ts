// FFmpeg/ffprobe implementations of the reel-media ports. Each reads the file once, writes
// nothing to disk and streams its result over stdout.
import { engineError, err, ok } from '@reelsmith/schema';
import {
  decodeF32le,
  parseReelFacts,
  parseSceneScores,
  splitGrayFrames,
} from '../domain/media-output.js';
import type {
  AudioDecoder,
  FrameSampler,
  ReelProbe,
  SceneScorer,
} from '../ports/reel-media.port.js';
import { ffmpegInput, runTool, type FfmpegDeps } from './ffmpeg-tool.js';

/** Scene scores are measured on frames this wide: plenty for cut detection, much faster. */
const SCENE_WIDTH = 160;

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

export function createFfprobeReelProbe({ runner, ffprobe = 'ffprobe' }: FfmpegDeps): ReelProbe {
  return {
    async probe({ path, signal }) {
      const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path];
      const failure = 'ffprobe could not read the file.';
      const run = await runTool(runner, { tool: ffprobe, args, input: path, failure, signal });
      if (!run.ok) return run;
      try {
        return parseReelFacts(JSON.parse(text(run.value)));
      } catch {
        return err(engineError('INPUT_CORRUPT', 'ffprobe returned output that is not JSON.'));
      }
    },
  };
}

/** `select='gte(scene,0)'` keeps every frame and attaches its scene score; metadata prints it. */
export function createFfmpegSceneScorer({ runner, ffmpeg = 'ffmpeg' }: FfmpegDeps): SceneScorer {
  return {
    async score({ path, signal }) {
      const filter = `scale=${String(SCENE_WIDTH)}:-2,select='gte(scene,0)',metadata=print:file=-`;
      const args = [...ffmpegInput(path), '-map', '0:v:0', '-an', '-sn', '-dn'];
      args.push('-vf', filter, '-f', 'null', '-');
      const failure = 'ffmpeg could not decode the video.';
      const run = await runTool(runner, { tool: ffmpeg, args, input: path, failure, signal });
      return run.ok ? ok(parseSceneScores(text(run.value))) : run;
    },
  };
}

/** Upright grey frames at a fixed rate, scaled to one size, as raw bytes on stdout. */
export function createFfmpegFrameSampler({ runner, ffmpeg = 'ffmpeg' }: FfmpegDeps): FrameSampler {
  return {
    async sample({ path, everyMs, width, height, signal }) {
      const rate = (1000 / Math.max(1, everyMs)).toFixed(6);
      const filter = `fps=${rate},scale=${String(width)}:${String(height)},format=gray`;
      const args = [...ffmpegInput(path), '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', filter];
      args.push('-f', 'rawvideo', '-pix_fmt', 'gray', '-');
      const failure = 'ffmpeg could not sample frames.';
      const run = await runTool(runner, { tool: ffmpeg, args, input: path, failure, signal });
      return run.ok ? ok(splitGrayFrames(run.value, width, height)) : run;
    },
  };
}

/** First audio stream → mono 32-bit float PCM on stdout. */
export function createFfmpegAudioDecoder({ runner, ffmpeg = 'ffmpeg' }: FfmpegDeps): AudioDecoder {
  return {
    async decode({ path, sampleRate, maxMs, signal }) {
      const args = [...ffmpegInput(path), '-map', '0:a:0', '-vn', '-sn', '-dn'];
      args.push('-t', (maxMs / 1000).toFixed(3), '-ac', '1', '-ar', String(sampleRate));
      args.push('-f', 'f32le', '-');
      const failure = 'ffmpeg could not decode the audio.';
      const run = await runTool(runner, { tool: ffmpeg, args, input: path, failure, signal });
      return run.ok ? ok({ samples: decodeF32le(run.value), sampleRate }) : run;
    },
  };
}
