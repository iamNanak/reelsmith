import { createHash } from 'node:crypto';
import { ok, type EngineError, type FrameRate, type Result } from '@reelsmith/schema';
import type { FrameCrop, FrameSink, FrameSource, RgbaFrame } from '../../src/ports/frame.port.js';

/**
 * Synthetic footage like spike D3's: a colour gradient whose alpha is a soft ellipse (the
 * "person mask"). A few base frames are made once and cycled, so long runs cost no JS time.
 */
const W = 1080;
const H = 1920;
const BASE_FRAMES = 4;

function makeFrame(k: number, size: { width: number; height: number }, mask: boolean) {
  const data = new Uint8Array(size.width * size.height * 4);
  const cy = size.height * 0.52 + k * 20;
  for (let y = 0; y < size.height; y += 1) {
    for (let x = 0; x < size.width; x += 1) {
      const o = (y * size.width + x) * 4;
      data[o] = (x * 255) / size.width;
      data[o + 1] = (y * 255) / size.height;
      data[o + 2] = (k * 60) % 256;
      const d = Math.hypot((x - size.width / 2) / 300, (y - cy) / 500);
      data[o + 3] = mask ? Math.round(Math.min(1, Math.max(0, (1.05 - d) / 0.1)) * 255) : 255;
    }
  }
  return { width: size.width, height: size.height, data };
}

const cache = new Map<string, RgbaFrame[]>();

function baseFrames(size: { width: number; height: number }, mask: boolean): RgbaFrame[] {
  const key = `${String(size.width)}x${String(size.height)}:${String(mask)}`;
  let frames = cache.get(key);
  if (frames === undefined) {
    frames = Array.from({ length: BASE_FRAMES }, (_, k) => makeFrame(k, size, mask));
    cache.set(key, frames);
  }
  return frames;
}

export interface SourceOptions {
  readonly frameCount: number;
  readonly rate?: FrameRate;
  /** How many frames are actually delivered (defaults to frameCount). */
  readonly deliver?: number;
  readonly mask?: boolean;
  readonly size?: { width: number; height: number };
  /** Throw this from the iterator before frame `at`. */
  readonly failAt?: { at: number; cause: Error };
  /** Encode's auto-reframe: frame i carries crops[i], and `crops()` lists them all up front. */
  readonly crops?: readonly FrameCrop[];
}

export function syntheticSource(options: SourceOptions): FrameSource {
  const frames = baseFrames(options.size ?? { width: W, height: H }, options.mask ?? true);
  const deliver = options.deliver ?? options.frameCount;
  const { crops } = options;
  const at = (i: number): RgbaFrame => {
    const frame = frames[i % frames.length] as RgbaFrame;
    const crop = crops?.[i];
    return crop === undefined ? frame : { ...frame, crop };
  };
  return {
    frameRate: options.rate ?? { num: 30, den: 1 },
    frameCount: options.frameCount,
    async *frames() {
      for (let i = 0; i < deliver; i += 1) {
        if (options.failAt?.at === i) throw options.failAt.cause;
        await Promise.resolve();
        yield at(i);
      }
    },
    ...(crops === undefined ? {} : { crops: () => Promise.resolve(crops) }),
  };
}

export interface RecordingSink extends FrameSink {
  readonly hashes: string[];
  readonly last: { frame: Uint8Array | undefined };
  readonly state: { closed: boolean; aborted: boolean };
}

export interface SinkOptions {
  /** Reject the write of frame `at` with `cause`. */
  readonly failAt?: { at: number; cause: Error };
  readonly onWrite?: (index: number) => void;
  readonly closeResult?: Result<{ outputPath: string }, EngineError>;
}

export function recordingSink(options: SinkOptions = {}): RecordingSink {
  const hashes: string[] = [];
  const last: { frame: Uint8Array | undefined } = { frame: undefined };
  const state = { closed: false, aborted: false };
  return {
    hashes,
    last,
    state,
    write(frame) {
      if (options.failAt?.at === hashes.length) return Promise.reject(options.failAt.cause);
      options.onWrite?.(hashes.length);
      hashes.push(createHash('sha256').update(frame).digest('hex'));
      last.frame = frame;
      return Promise.resolve();
    },
    close() {
      state.closed = true;
      return Promise.resolve(options.closeResult ?? ok({ outputPath: '/tmp/reel.mp4' }));
    },
    abort() {
      state.aborted = true;
      return Promise.resolve();
    },
  };
}
