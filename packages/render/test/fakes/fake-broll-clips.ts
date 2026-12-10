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
}

export interface FakeClipOptions {
  /** Images a clip at this path hands out before it ends; `req.frames` when absent. */
  readonly imagesPerPath?: Readonly<Record<string, number>>;
  /** Alpha of every image; 255 by default. */
  readonly alpha?: number;
}

/** A solid image of the request's box whose red channel is the frame index (mod 256). */
function frameImage(req: BrollClipRequest, index: number, alpha: number): RgbaImage {
  const { width, height } = req.box;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([index % 256, 0, 0, alpha], i);
  return { width, height, data };
}

function readerFor(reader: FakeClipReader, count: number, alpha: number): BrollClipFrames {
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
  const alpha = options.alpha ?? 255;
  return {
    readers,
    open: (req) => {
      if (req.path === '/missing') {
        return Promise.resolve(err(engineError('BROLL_FILE_NOT_FOUND', 'gone')));
      }
      const reader: FakeClipReader = { req, yielded: 0, closed: false };
      readers.push(reader);
      const count = options.imagesPerPath?.[req.path] ?? req.frames;
      return Promise.resolve(ok(readerFor(reader, count, alpha)));
    },
  };
}
