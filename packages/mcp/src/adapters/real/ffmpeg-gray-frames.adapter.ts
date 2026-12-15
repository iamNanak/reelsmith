import type { GrayFrame } from '@reelsmith/clone';
import type { ProcessRunner } from '@reelsmith/platform';
import { engineError, err, ok } from '@reelsmith/schema';
import type { GrayFrameRequest, GrayFrameSampler } from '../../ports/gray-frames.port.js';

export interface GrayFramesOptions {
  readonly runner: ProcessRunner;
  readonly findBinary: (name: string) => Promise<string | undefined>;
}

/**
 * The centre of the picture at the request's shape (9:16 for the reel), then scaled: a landscape
 * source is cropped the way the reel frames it, not squeezed, so glyph edges stay sharp. A source
 * already that shape is only scaled. (`\,` escapes the comma inside the filter expression.)
 */
function filterFor(width: number, height: number): string {
  const [w, h] = [String(width), String(height)];
  const crop = `crop=min(iw\\,ih*${w}/${h}):min(ih\\,iw*${h}/${w})`;
  return `${crop},scale=${w}:${h},format=gray`;
}

function frameArgs(req: { path: string; atMs: number; width: number; height: number }): string[] {
  const seek = ['-v', 'error', '-ss', (req.atMs / 1000).toFixed(3), '-i', req.path];
  const filter = filterFor(req.width, req.height);
  return [...seek, '-frames:v', '1', '-vf', filter, '-f', 'rawvideo', '-'];
}

/** One frame, or undefined when ffmpeg failed or returned less than a whole frame. */
async function readOne(
  options: GrayFramesOptions,
  at: { ffmpeg: string; req: GrayFrameRequest; atMs: number },
): Promise<GrayFrame | undefined> {
  const { req } = at;
  const args = frameArgs({ path: req.path, atMs: at.atMs, width: req.width, height: req.height });
  const signal = req.signal === undefined ? {} : { signal: req.signal };
  const run = await options.runner.run({ file: at.ffmpeg, args }, signal);
  const size = req.width * req.height;
  if (!run.ok || run.value.stdout.length < size) return undefined;
  return { width: req.width, height: req.height, pixels: run.value.stdout.subarray(0, size) };
}

/**
 * Grey frames through the user's ffmpeg, one small frame per time. A time that cannot be read
 * (past the end, a damaged spot) is left out; the caller decides whether enough came back.
 */
export function createFfmpegGrayFrames(options: GrayFramesOptions): GrayFrameSampler {
  return {
    sample: async (req) => {
      const ffmpeg = await options.findBinary('ffmpeg');
      if (ffmpeg === undefined) {
        return err(engineError('TOOL_MISSING', 'ffmpeg was not found.'));
      }
      const frames: GrayFrame[] = [];
      for (const atMs of req.atMs) {
        if (req.signal?.aborted === true) {
          return err(engineError('ABORTED', 'Frame sampling was cancelled.'));
        }
        const one = await readOne(options, { ffmpeg, req, atMs });
        if (one !== undefined) frames.push(one);
      }
      return ok(frames);
    },
  };
}
