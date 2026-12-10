import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { autoCorrection, colourStats, type ColourCorrection } from '../domain/auto-colour.js';
import { classifyFfmpegFailure } from '../domain/classify-failure.js';
import { colourSampleArgs, SAMPLE_FRAME_BYTES } from '../domain/colour-sample.js';
import type { VideoFacts } from '../domain/probe-facts.js';
import { sourceColourOf } from '../domain/video-chain.js';
import type { ToolDeps } from './run-tool.js';

export interface MeasureColourRequest {
  readonly sourcePath: string;
  readonly video: VideoFacts;
  /** 0–1: how much of the computed correction to use. */
  readonly strength: number;
  readonly signal?: AbortSignal;
}

/**
 * Samples the clip's key frames and works out its auto colour correction. The same clip and
 * strength always give the same correction.
 */
export async function measureColour(
  deps: ToolDeps,
  req: MeasureColourRequest,
): Promise<Result<ColourCorrection, EngineError>> {
  const args = colourSampleArgs(req.sourcePath, sourceColourOf(req.video));
  const reading = deps.runner.spawnFrames(
    { file: deps.ffmpegPath, args },
    { frameBytes: SAMPLE_FRAME_BYTES, ...(req.signal === undefined ? {} : { signal: req.signal }) },
  );
  const frames: Uint8Array[] = [];
  for await (const frame of reading.frames()) frames.push(frame);
  const exit = await reading.done();
  if (!exit.ok) return err(classifyFfmpegFailure(exit.error));
  if (frames.length === 0) {
    return err(engineError('INPUT_CORRUPT', 'No frame of the clip could be read for colour.'));
  }
  const pixels = new Uint8Array(frames.length * SAMPLE_FRAME_BYTES);
  frames.forEach((frame, i) => {
    pixels.set(frame, i * SAMPLE_FRAME_BYTES);
  });
  return ok(autoCorrection(colourStats(pixels), req.strength));
}
