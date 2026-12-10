import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { brollUnsupported } from '../domain/broll-media.js';
import {
  brollClipCommand,
  brollClipSize,
  type BrollClipRequest,
} from '../domain/broll-clip-command.js';
import type { Size } from '../domain/cover-fit.js';
import { sourceColourOf } from '../domain/video-chain.js';
import type { FrameReading } from '../ports/process-runner.port.js';
import type { SourceProbe } from '../ports/source-probe.port.js';
import { checkExit, EncodeFailure, linkedAbort } from './frame-stream.js';
import type { ToolDeps } from './run-tool.js';

/* Structurally the same as render's image shape (0003); encode never imports render. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface BrollClipFrames {
  /**
   * Exactly `frames` images of the clip size (the box for cover, the fitted size for contain).
   * FFmpeg starts on the first call; iterate once only. Leaving the loop early stops it.
   */
  frames(): AsyncIterable<RgbaImage>;
  /** Stops FFmpeg if it is still running and waits for it to exit. */
  close(): Promise<void>;
}

export interface BrollClipDeps extends ToolDeps {
  readonly probe: SourceProbe;
}

/** Frames FFmpeg may run ahead of render, as for the source clip (open-source-frames). */
const READ_AHEAD_FRAMES = 4;

interface ClipRun {
  readonly req: BrollClipRequest;
  readonly args: readonly string[];
  readonly size: Size;
  readonly stop: AbortController;
  reading?: FrameReading;
}

const image = (size: Size, data: Uint8Array): RgbaImage => ({ ...size, data });

/** Reads FFmpeg's frames, then repeats the last one if it ended short of `frames`. */
async function* streamClip(deps: BrollClipDeps, run: ClipRun): AsyncGenerator<RgbaImage> {
  const { width, height } = run.size;
  const reading = deps.runner.spawnFrames(
    { file: deps.ffmpegPath, args: run.args },
    { signal: run.stop.signal, frameBytes: width * height * 4, ahead: READ_AHEAD_FRAMES },
  );
  run.reading = reading;
  let count = 0;
  let last: Uint8Array | undefined;
  let drained = false;
  try {
    for await (const data of reading.frames()) {
      last = data;
      count += 1;
      yield image(run.size, data);
    }
    drained = true;
  } finally {
    // Stop FFmpeg only when the consumer left early; a clip that simply ended is checked below.
    if (!drained) run.stop.abort();
  }
  await checkExit(reading);
  if (last === undefined) {
    throw new EncodeFailure(brollUnsupported(run.req.path, 'gave no frames to show'));
  }
  for (; count < run.req.frames; count += 1) yield image(run.size, last.slice());
}

function clipFrames(deps: BrollClipDeps, run: ClipRun): BrollClipFrames {
  return {
    frames: () => streamClip(deps, run),
    close: async () => {
      run.stop.abort();
      await run.reading?.done();
    },
  };
}

/**
 * One B-roll clip window as RGBA images on the reel's frame grid: trimmed, colour brought to
 * 8-bit BT.709, fitted to the box, muted, held on its last frame (or looped). The file is
 * probed here for its colour and upright size; render never sees either.
 */
export async function openBrollClip(
  deps: BrollClipDeps,
  req: BrollClipRequest,
): Promise<Result<BrollClipFrames, EngineError>> {
  const probed = await deps.probe.probe(req.path, req.signal);
  if (!probed.ok) return probed;
  const { video } = probed.value;
  if (video === undefined) return err(brollUnsupported(req.path, 'has no video stream'));
  const display = { width: video.displayWidth, height: video.displayHeight };
  if (display.width <= 0 || display.height <= 0) {
    return err(brollUnsupported(req.path, 'has a video stream with no size'));
  }
  const args = brollClipCommand({ ...req, colour: sourceColourOf(video), display });
  const size = brollClipSize(display, req.box, req.mode);
  return ok(clipFrames(deps, { req, args, size, stop: linkedAbort(req.signal) }));
}
