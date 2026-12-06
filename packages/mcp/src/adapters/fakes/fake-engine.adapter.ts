import { ok } from '@reelsmith/schema';
import type { MusicLibrary, SlotValidator, StyleCatalog } from '../../ports/catalog.port.js';
import type { FrameGrabber } from '../../ports/frame-grabber.port.js';

/** An 18×32 grey JPEG (229 bytes), made with ffmpeg's `color` source. */
const TINY_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAg+Pkk+SVVVVVVVVWRdZGhoaGRkZGRoaGhwcHCDg4NwcHBoaHBwfHyDg4+Tj4eHg4eTk5ubm7q6srLZ2eD/////xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAAAAQQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAgABIDASIAAhEAAxEA/9oADAMBAAIRAxEAPwCAAVpAAAAAAH//2Q==';

function tinyJpeg(): Uint8Array {
  return Uint8Array.from(Buffer.from(TINY_JPEG_BASE64, 'base64'));
}

/** Returns the same tiny JPEG for every requested moment; never reads the file. */
export function createFakeFrameGrabber(): FrameGrabber {
  return {
    grab: (req) => Promise.resolve(ok(req.atMs.map((atMs) => ({ atMs, jpeg: tinyJpeg() })))),
  };
}

export function createFakeSlotValidator(): SlotValidator {
  return { validate: () => Promise.resolve([]) };
}

export function createFakeStyleCatalog(): StyleCatalog {
  return {
    listStyles: () =>
      Promise.resolve([
        {
          id: 'billboard',
          title: 'Billboard (fake)',
          slots: { type: 'object', properties: { featured: { type: 'array' } } },
        },
      ]),
  };
}

export function createFakeMusicLibrary(): MusicLibrary {
  return { listTrackIds: () => Promise.resolve(['lofi-warm-01']) };
}
