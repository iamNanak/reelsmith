import { describe, expect, it, vi } from 'vitest';
import { createFakeBrollClips } from '../../test/fakes/fake-broll-clips.js';
import { createFakeImageDecoder } from '../../test/fakes/fake-image-decoder.js';
import type { BrollMediaMap } from '../domain/broll-media.js';
import { frameStartMs } from '../domain/frame-clock.js';
import type { WantedArt } from './broll-art.js';
import { createBrollArtStore } from './broll-art-store.js';

const RATE = { num: 30, den: 1 };
const BOX = { width: 8, height: 4 };
const FIT = {
  mode: 'contain' as const,
  backdrop: { size: { width: 10, height: 20 }, blurPx: 4, darken: 0.4 },
};

const media: BrollMediaMap = {
  v: { kind: 'video', path: '/c/v.mp4', width: 1920, height: 1080, durationMs: 9000 },
  v2: { kind: 'video', path: '/c/v.mp4', width: 1920, height: 1080, durationMs: 9000 },
  p: { kind: 'image', path: '/c/p.jpg', width: 400, height: 300 },
};

const want = (id: string, [startMs, endMs]: [number, number], extra: Partial<WantedArt> = {}) => ({
  id,
  box: BOX,
  mode: 'cover' as const,
  range: { startMs, endMs },
  ...extra,
});

/** As a full render: warm up at the earliest start, then every frame 0–59 in order. */
async function blurredInFullRender(wanted: WantedArt[]): Promise<(number | undefined)[]> {
  const decoder = createFakeImageDecoder();
  const made = createBrollArtStore(
    { decoder, clips: createFakeBrollClips() },
    { wanted, media, rate: RATE },
  );
  if (!made.ok) throw new Error(made.error.message);
  const spy = vi.spyOn(decoder, 'blurredBackdrop');
  await made.value.prepare(Math.min(...wanted.map((w) => w.range.startMs)));
  for (let frame = 0; frame < 60; frame += 1) await made.value.prepare(frameStartMs(RATE, frame));
  await made.value.close();
  return spy.mock.calls.map(([req]) => req.image.data[0]);
}

const GROUPS = [4, 8, 12, 16, 20, 24, 28];

describe('BrollArtStore: the first clip image of the earliest start', () => {
  it('two clips sharing the earliest (off-grid) start both blur image 0', async () => {
    const blurred = await blurredInFullRender([
      want('v', [1010, 2000], FIT),
      want('v2', [1010, 2000], FIT),
    ]);
    expect(blurred).toEqual([0, 0, ...GROUPS.flatMap((g) => [g, g])]);
  });

  it('a picture as earliest item and a clip at that same ms: the clip blurs image 0', async () => {
    const blurred = await blurredInFullRender([
      want('p', [1010, 2000]),
      want('v', [1010, 2000], FIT),
    ]);
    expect(blurred).toEqual([0, ...GROUPS]);
  });

  it('a clip a hair above a grid point after the earliest blurs image 1 first', async () => {
    const start = frameStartMs(RATE, 45) + 1e-9;
    const blurred = await blurredInFullRender([
      want('p', [1010, 2000]),
      want('v', [start, start + 500], FIT),
    ]);
    expect(blurred).toEqual([1, 4, 8, 12]);
  });
});
