import type { GrayFrame } from '@reelsmith/clone';
import type { ProcessRunner } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { GrayFrameRequest, GrayFrameSampler } from '../../ports/gray-frames.port.js';

export interface GrayFramesOptions {
  readonly runner: ProcessRunner;
  readonly findBinary: (name: string) => Promise<string | undefined>;
}

function frameArgs(req: { path: string; atMs: number; width: number; height: number }): string[] {
  const seek = ['-v', 'error', '-ss', (req.atMs / 1000).toFixed(3), '-i', req.path];
  const scale = `scale=${String(req.width)}:${String(req.height)},format=gray`;
  return [...seek, '-frames:v', '1', '-vf', scale, '-f', 'rawvideo', '-'];
}

async function readOne(
  options: GrayFramesOptions,
  at: { ffmpeg: string; req: GrayFrameRequest; atMs: number },
): Promise<Result<GrayFrame, EngineError>> {
  const { req } = at;
  const args = frameArgs({ path: req.path, atMs: at.atMs, width: req.width, height: req.height });
  const signal = req.signal === undefined ? {} : { signal: req.signal };
  const run = await options.runner.run({ file: at.ffmpeg, args }, signal);
  const where = `${req.path} at ${String(at.atMs)} ms`;
  if (!run.ok) {
    const code = req.signal?.aborted === true ? 'ABORTED' : 'INPUT_CORRUPT';
    return err(
      engineError(code, `ffmpeg could not read ${where}.`, run.error.stderrTail.slice(-300)),
    );
  }
  const size = req.width * req.height;
  if (run.value.stdout.length < size) {
    return err(engineError('INPUT_CORRUPT', `No frame in ${where}.`));
  }
  return ok({ width: req.width, height: req.height, pixels: run.value.stdout.subarray(0, size) });
}

/** Grey frames through the user's ffmpeg, one small frame per time (`scale,format=gray`). */
export function createFfmpegGrayFrames(options: GrayFramesOptions): GrayFrameSampler {
  return {
    sample: async (req) => {
      const ffmpeg = await options.findBinary('ffmpeg');
      if (ffmpeg === undefined) {
        return err(engineError('TOOL_MISSING', 'ffmpeg was not found.'));
      }
      const frames: GrayFrame[] = [];
      for (const atMs of req.atMs) {
        const one = await readOne(options, { ffmpeg, req, atMs });
        if (!one.ok) return one;
        frames.push(one.value);
      }
      return ok(frames);
    },
  };
}
