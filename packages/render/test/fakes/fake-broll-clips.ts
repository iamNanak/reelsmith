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

function readerFor(
  reader: FakeClipReader,
  count: number,
  extra: { alpha: number; closeCalls: number[]; slot: number },
): BrollClipFrames {
  const { alpha, closeCalls, slot } = extra;
  let started = false;
  async function* images(): AsyncGenerator<RgbaImage> {
    for (let index = 0; index < count && !reader.closed; index += 1) {
      await Promise.resolve();
      reader.yielded += 1;
      yield frameImage(reader.req, index, alpha);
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
      return Promise.resolve();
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
  const opened = (req: BrollClipRequest) => {
    const reader: FakeClipReader = { req, yielded: 0, closed: false };
    const slot = readers.push(reader) - 1;
    closeCalls[slot] = 0;
    const count = options.imagesPerPath?.[req.path] ?? req.frames;
    return ok(readerFor(reader, count, { alpha, closeCalls, slot }));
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
