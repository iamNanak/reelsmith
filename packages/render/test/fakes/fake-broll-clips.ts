import { engineError, err, ok } from '@reelsmith/schema';
import type {
  BrollClipFrames,
  BrollClipRequest,
  BrollClipSource,
} from '../../src/ports/broll-clip.port.js';
import type { RgbaImage } from '../../src/ports/surface.port.js';

/** One opened reader: what was asked, how many images it handed out, whether it was closed. */
export interface FakeClipReader {
  readonly req: BrollClipRequest;
  yielded: number;
  closed: boolean;
  /** True once frames() was first pulled (the real reader starts FFmpeg here). */
  reading: boolean;
}

export interface FakeBrollClips extends BrollClipSource {
  readonly readers: FakeClipReader[];
  /** With `holdOpen`: lets every open() waiting so far resolve. */
  finishOpens(): void;
  /** How many times each reader's close() was called, by open order. */
  readonly closeCalls: number[];
}

export interface FakeClipOptions {
  /** Images a clip at this path hands out before it ends; `req.frames` when absent. */
  readonly imagesPerPath?: Readonly<Record<string, number>>;
  /** Alpha of every image; 255 by default. */
  readonly alpha?: number;
  /** Alpha of image `index`, over `alpha`. */
  readonly alphaAt?: (index: number) => number;
  /** Every reader's close() rejects (after marking it closed). */
  readonly closeFails?: true;
  /** open() resolves only when finishOpens() is called. */
  readonly holdOpen?: true;
}

/** A solid image of the request's box whose red channel is the frame index (mod 256). */
function frameImage(req: BrollClipRequest, index: number, alpha: number): RgbaImage {
  const { width, height } = req.box;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([index % 256, 0, 0, alpha], i);
  return { width, height, data };
}

interface ReaderExtra {
  readonly alphaAt: (index: number) => number;
  readonly closeCalls: number[];
  readonly slot: number;
  readonly closeFails: boolean;
}

function readerFor(reader: FakeClipReader, count: number, extra: ReaderExtra): BrollClipFrames {
  const { alphaAt, closeCalls, slot } = extra;
  let started = false;
  async function* images(): AsyncGenerator<RgbaImage> {
    reader.reading = true;
    for (let index = 0; index < count && !reader.closed; index += 1) {
      await Promise.resolve();
      reader.yielded += 1;
      yield frameImage(reader.req, index, alphaAt(index));
    }
  }
  return {
    frames: () => {
      if (started) throw new Error('frames() can be iterated once');
      started = true;
      return images();
    },
    close: () => {
      closeCalls[slot] = (closeCalls[slot] ?? 0) + 1;
      reader.closed = true;
      return extra.closeFails ? Promise.reject(new Error('close failed')) : Promise.resolve();
    },
  };
}

/**
 * Records every open; each reader yields `imagesPerPath[path]` (default `req.frames`) solid
 * images with red = frame index. A path of `/missing` fails to open with BROLL_FILE_NOT_FOUND.
 */
export function createFakeBrollClips(options: FakeClipOptions = {}): FakeBrollClips {
  const readers: FakeClipReader[] = [];
  const closeCalls: number[] = [];
  const waiting: (() => void)[] = [];
  const alpha = options.alpha ?? 255;
  const alphaAt = options.alphaAt ?? (() => alpha);
  const closeFails = options.closeFails === true;
  const opened = (req: BrollClipRequest) => {
    const reader: FakeClipReader = { req, yielded: 0, closed: false, reading: false };
    const slot = readers.push(reader) - 1;
    closeCalls[slot] = 0;
    const count = options.imagesPerPath?.[req.path] ?? req.frames;
    return ok(readerFor(reader, count, { alphaAt, closeCalls, slot, closeFails }));
  };
  return {
    readers,
    closeCalls,
    finishOpens: () => {
      for (const go of waiting.splice(0)) go();
    },
    open: async (req) => {
      if (req.path === '/missing') return err(engineError('BROLL_FILE_NOT_FOUND', 'gone'));
      if (options.holdOpen === true) await new Promise<void>((go) => waiting.push(go));
      return opened(req);
    },
  };
}
