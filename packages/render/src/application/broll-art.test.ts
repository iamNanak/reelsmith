import { engineError, err } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeImageDecoder } from '../../test/fakes/fake-image-decoder.js';
import type { BrollMediaMap } from '../domain/broll-media.js';
import type { RgbaImage } from '../ports/surface.port.js';
import { decodeTarget, planBrollArt, type WantedArt } from './broll-art.js';
import { createBrollArtStore, PREFETCH_MS } from './broll-art-store.js';

const media = {
  a: { kind: 'image', path: '/p/a.jpg', width: 4000, height: 3000 },
  b: { kind: 'image', path: '/p/a.jpg', width: 4000, height: 3000 },
  v: { kind: 'video', path: '/p/v.mp4', width: 1920, height: 1080, durationMs: 2000 },
} as const;
const FULL = { width: 1080, height: 1920 };
const CARD = { width: 864, height: 1080 };

const ALWAYS = { startMs: 0, endMs: 10_000 };
const RATE = { num: 30, den: 1 };

type Wanted = Omit<WantedArt, 'range'> & { range?: WantedArt['range'] };

/** Every wanted picture on screen at 0 ms: the art the passes would get on the first frame. */
async function loadBrollArt(
  deps: { decoder: ReturnType<typeof createFakeImageDecoder> },
  req: { wanted: Wanted[]; media: BrollMediaMap },
) {
  const wanted = req.wanted.map((w) => ({ ...w, range: w.range ?? ALWAYS }));
  const store = createBrollArtStore(deps, { wanted, media: req.media, rate: RATE });
  if (!store.ok) return store;
  const ready = await store.value.prepare(0);
  if (!ready.ok) return ready;
  const art = new Map(
    wanted.flatMap((w) => {
      const one = store.value.get(w.id);
      return one === undefined ? [] : [[w.id, one] as const];
    }),
  );
  return { ok: true as const, value: art };
}

describe('BrollArtStore: what it decodes', () => {
  it('two ids, same file, same box -> one decode call', async () => {
    const decoder = createFakeImageDecoder();
    const art = await loadBrollArt(
      { decoder },
      {
        wanted: [
          { id: 'a', box: FULL, mode: 'cover' },
          { id: 'b', box: FULL, mode: 'cover' },
        ],
        media,
      },
    );
    expect(art.ok && art.value.size).toBe(2);
    expect(decoder.decodes).toHaveLength(1);
  });

  it('same file, card and full boxes -> two decode calls', async () => {
    const decoder = createFakeImageDecoder();
    await loadBrollArt(
      { decoder },
      {
        wanted: [
          { id: 'a', box: FULL, mode: 'cover' },
          { id: 'b', box: CARD, mode: 'contain' },
        ],
        media,
      },
    );
    expect(decoder.decodes).toHaveLength(2);
  });

  it('decodes at the size that covers the box, never above twice its long side', async () => {
    const decoder = createFakeImageDecoder();
    await loadBrollArt({ decoder }, { wanted: [{ id: 'a', box: FULL, mode: 'cover' }], media });
    // 4000x3000 covering 1080x1920 needs 2560x1920; the cap is 3840.
    expect(decoder.decodes[0]?.maxSize).toEqual({ width: 2560, height: 1920 });
  });

  it('contain decodes at the box size', async () => {
    const decoder = createFakeImageDecoder();
    await loadBrollArt({ decoder }, { wanted: [{ id: 'a', box: CARD, mode: 'contain' }], media });
    expect(decoder.decodes[0]?.maxSize).toEqual(CARD);
  });

  it('fit asks for a backdrop; others do not', async () => {
    const decoder = createFakeImageDecoder();
    const backdrop = { size: FULL, blurPx: 40, darken: 0.4 };
    const art = await loadBrollArt(
      { decoder },
      {
        wanted: [
          { id: 'a', box: FULL, mode: 'contain', backdrop },
          { id: 'b', box: CARD, mode: 'cover' },
        ],
        media,
      },
    );
    expect(decoder.backdrops).toEqual([backdrop]);
    expect(art.ok && art.value.get('a')?.backdrop).toBeDefined();
    expect(art.ok && art.value.get('b')?.backdrop).toBeUndefined();
  });

  it('no media entry -> BROLL_MEDIA_MISSING', async () => {
    const decoder = createFakeImageDecoder();
    const missing = await loadBrollArt(
      { decoder },
      { wanted: [{ id: 'zzz', box: FULL, mode: 'cover' }], media },
    );
    expect(!missing.ok && missing.error.code).toBe('BROLL_MEDIA_MISSING');
    expect(decoder.decodes).toHaveLength(0);
  });

  it('video item gets a clip plan', () => {
    // 1000..3000 is the window, 3000..3500 a back-to-back hold: 75 frames at 30 fps.
    const range = { startMs: 1000, endMs: 3500 };
    const plans = planBrollArt(
      [
        { id: 'v', box: FULL, mode: 'cover', range, trimStartMs: 1500 },
        { id: 'w', box: CARD, mode: 'contain', range: { startMs: 0, endMs: 1000 } },
      ],
      { v: media.v, w: { ...media.v, width: 7680, height: 4320 } },
      RATE,
    );
    if (!plans.ok) throw new Error(plans.error.message);
    const [v, w] = plans.value;
    expect(v?.clip).toEqual({ trimStartMs: 1500, loop: false, frames: 75 });
    expect(v?.target).toEqual(FULL);
    expect(w?.clip).toEqual({ trimStartMs: 0, loop: false, frames: 30 });
    // No 2x cap, no source size: the clip reader fits into the box itself.
    expect(w?.target).toEqual(CARD);
  });

  it('a trim inside the last frame is clamped to one frame before the end (I1)', () => {
    const range = { startMs: 0, endMs: 1000 };
    const clip = { ...media.v, fps: { num: 30, den: 1 } };
    const at = (trimStartMs: number, found: BrollMediaMap[string] = clip) => {
      const plans = planBrollArt(
        [{ id: 'v', box: FULL, mode: 'cover', range, trimStartMs }],
        { v: found },
        RATE,
      );
      return plans.ok ? plans.value[0]?.clip?.trimStartMs : undefined;
    };
    expect(at(1990)).toBeCloseTo(2000 - 1000 / 30, 6);
    expect(at(1950)).toBe(1950);
    // Unknown frame rate: one frame counts as 100 ms; a clip shorter than a frame starts at 0.
    expect(at(1950, media.v)).toBe(1900);
    expect(at(40, { ...clip, durationMs: 20 })).toBe(0);
  });

  it('animated gif has loop true and trim 0', () => {
    const gif = {
      kind: 'video',
      path: '/p/a.gif',
      width: 480,
      height: 480,
      animated: true,
    } as const;
    const plans = planBrollArt(
      [{ id: 'g', box: CARD, mode: 'cover', range: { startMs: 0, endMs: 2000 }, trimStartMs: 500 }],
      { g: gif },
      RATE,
    );
    expect(plans.ok && plans.value[0]?.clip).toEqual({ trimStartMs: 0, loop: true, frames: 60 });
  });

  it('a 20000x1000 panorama in a 1080x1920 cover box is not capped below the box', () => {
    const target = decodeTarget({ width: 20000, height: 1000 }, FULL, 'cover');
    expect(target.height).toBeGreaterThanOrEqual(1920);
    expect(target.width).toBeGreaterThanOrEqual(1080);
    // Nothing is shrunk: the decoder (fit, never up) hands back the whole panorama.
    const scale = Math.min(1, target.width / 20000, target.height / 1000);
    expect(scale).toBe(1);
  });
});

describe('BrollArtStore: when it decodes and lets go', () => {
  const files: BrollMediaMap = {
    a: { kind: 'image', path: '/p/a.jpg', width: 400, height: 300 },
    b: { kind: 'image', path: '/p/b.jpg', width: 400, height: 300 },
    a2: { kind: 'image', path: '/p/a.jpg', width: 400, height: 300 },
  };
  const want = (
    id: string,
    [startMs, endMs]: [number, number],
    extra: Partial<WantedArt> = {},
  ) => ({
    id,
    box: CARD,
    mode: 'cover' as const,
    range: { startMs, endMs },
    ...extra,
  });

  function storeOf(wanted: WantedArt[], decoder = createFakeImageDecoder()) {
    const released: RgbaImage[] = [];
    const store = createBrollArtStore(
      { decoder, release: (image) => released.push(image) },
      { wanted, media: files, rate: RATE },
    );
    if (!store.ok) throw new Error(store.error.message);
    return { store: store.value, decoder, released };
  }

  it('starts a decode PREFETCH_MS before the window, draws inside it, lets go at its end', async () => {
    const { store, decoder, released } = storeOf([
      want('a', [5000, 6000]),
      want('b', [9000, 10_000]),
    ]);
    await store.prepare(0);
    expect(decoder.decodes).toHaveLength(0);
    await store.prepare(5000 - PREFETCH_MS);
    expect(decoder.decodes.map((d) => d.path)).toEqual(['/p/a.jpg']);
    expect(store.get('a')).toBeUndefined();
    await store.prepare(5000);
    const art = store.get('a');
    expect(art).toBeDefined();
    await store.prepare(5999);
    expect(released).toEqual([]);
    await store.prepare(6000);
    expect(store.get('a')).toBeUndefined();
    expect(released).toEqual([art?.picture.image]);
    expect(decoder.decodes).toHaveLength(1);
  });

  it('two items on one file keep one decode until the later one ends', async () => {
    const { store, decoder, released } = storeOf([
      want('a', [1000, 2000]),
      want('a2', [5000, 6000]),
    ]);
    for (const atMs of [1000, 2000, 4000, 5000]) await store.prepare(atMs);
    expect(store.get('a')).toBeUndefined();
    expect(store.get('a2')).toBeDefined();
    expect(released).toEqual([]);
    await store.prepare(6000);
    expect(released).toHaveLength(1);
    expect(decoder.decodes).toHaveLength(1);
  });

  it('a fit lets go of its backdrop and its picture', async () => {
    const backdrop = { size: FULL, blurPx: 40, darken: 0.4 };
    const { store, released } = storeOf([want('a', [0, 1000], { backdrop, mode: 'contain' })]);
    await store.prepare(0);
    const art = store.get('a');
    expect(art?.backdrop).toBeDefined();
    await store.prepare(1000);
    expect(released).toEqual([art?.picture.image, art?.backdrop]);
  });

  it('a picture that fails to decode fails the frame that first shows it', async () => {
    const decoder = createFakeImageDecoder();
    const failing = {
      ...decoder,
      decode: (req: { path: string; maxSize: { width: number; height: number } }) =>
        req.path === '/p/b.jpg'
          ? Promise.resolve(err(engineError('BROLL_UNSUPPORTED', 'b is corrupt')))
          : decoder.decode(req),
    };
    const { store } = storeOf([want('a', [0, 1000]), want('b', [2000, 3000])], failing);
    expect((await store.prepare(0)).ok).toBe(true);
    expect((await store.prepare(1999)).ok).toBe(true);
    const failed = await store.prepare(2000);
    expect(!failed.ok && failed.error.code).toBe('BROLL_UNSUPPORTED');
  });
});
