import { ok } from '@reelsmith/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BrollClipSource } from '../ports/broll-clip.port.js';
import type { ImageDecoder } from '../ports/image-decoder.port.js';
import type { RgbaImage } from '../ports/surface.port.js';
import type { ArtPlan } from './broll-art.js';
import { frameStartMs } from '../domain/frame-clock.js';
import { ClipArt, firstImageOf } from './broll-clip-art.js';

const IMAGES = 10;

/** A clip whose image k has data[0] = k. */
const clips: BrollClipSource = {
  open: () =>
    Promise.resolve(
      ok({
        frames: async function* () {
          for (let k = 0; k < IMAGES; k += 1)
            yield await Promise.resolve({ width: 1, height: 1, data: Uint8Array.of(k, 0, 0, 255) });
        },
        close: () => Promise.resolve(),
      }),
    ),
};

const plan: ArtPlan = {
  want: {
    id: 'v',
    box: { width: 1, height: 1 },
    mode: 'contain',
    backdrop: { size: { width: 2, height: 2 }, blurPx: 4, darken: 0.3 },
    range: { startMs: 0, endMs: 1000 },
  },
  path: '/clips/v.mp4',
  target: { width: 1, height: 1 },
  pictureKey: 'v',
  clip: { trimStartMs: 0, loop: false, frames: IMAGES },
};

const RATE = { num: 30, den: 1 };

let blurred: number[];
let art: ClipArt;
let decoder: ImageDecoder;

beforeEach(() => {
  blurred = [];
  decoder = {
    blurredBackdrop: (req: { image: RgbaImage }) => {
      blurred.push(req.image.data[0] ?? -1);
      return Promise.resolve(ok(req.image));
    },
  } as unknown as ImageDecoder;
  art = new ClipArt({ clips, decoder, rate: RATE }, plan);
});

describe('ClipArt backdrop groups', () => {
  it('at(5) blurs image 4', async () => {
    await art.at(5);
    expect(blurred).toEqual([4]);
  });

  it('sequential frames blur images 0 and 4 only', async () => {
    for (let k = 0; k <= 7; k += 1) await art.at(k);
    expect(blurred).toEqual([0, 4]);
  });

  it('at(5) still draws image 5 over the group backdrop', async () => {
    const drawn = await art.at(5);
    expect(drawn.ok && drawn.value.picture.image.data[0]).toBe(5);
  });
});

/** A clip whose window starts between frames and after the earliest B-roll: image 1 is first. */
describe('ClipArt backdrop groups: an off-grid clip', () => {
  const offGrid = (): ClipArt => new ClipArt({ clips, decoder, rate: RATE, firstImage: 1 }, plan);

  it('sequential frames from k=1 blur images 1, 4 and 8 (as before)', async () => {
    const clip = offGrid();
    for (let k = 1; k <= 9; k += 1) await clip.at(k);
    expect(blurred).toEqual([1, 4, 8]);
  });

  it('a draft starting mid-group at k=6 blurs image 4', async () => {
    await offGrid().at(6);
    expect(blurred).toEqual([4]);
  });

  it('a draft starting at k=2 blurs image 1, as the full render did', async () => {
    await offGrid().at(2);
    expect(blurred).toEqual([1]);
  });
});

describe('firstImageOf', () => {
  it('is 0 for the earliest start, even between frames (the warm-up asks for it)', () => {
    expect(firstImageOf(1010, 1010, RATE)).toBe(0);
  });

  it('is 0 on the frame grid and 1 between frames', () => {
    expect(firstImageOf(2000, 1010, RATE)).toBe(0);
    expect(firstImageOf(3010, 1010, RATE)).toBe(1);
  });

  it('is 1 for a start a hair above a grid point: the store skips that frame (atMs < start)', () => {
    expect(firstImageOf(frameStartMs(RATE, 60) + 1e-9, 1010, RATE)).toBe(1);
  });
});
