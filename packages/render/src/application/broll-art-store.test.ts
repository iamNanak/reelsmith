import { describe, expect, it, vi } from 'vitest';
import { createFakeBrollClips, type FakeBrollClips } from '../../test/fakes/fake-broll-clips.js';
import { createFakeImageDecoder } from '../../test/fakes/fake-image-decoder.js';
import type { BrollMediaMap } from '../domain/broll-media.js';
import { frameStartMs } from '../domain/frame-clock.js';
import type { RgbaImage } from '../ports/surface.port.js';
import type { WantedArt } from './broll-art.js';
import { CLIP_BACKDROP_EVERY, createBrollArtStore, PREFETCH_MS } from './broll-art-store.js';

const RATE = { num: 30, den: 1 };
const BOX = { width: 8, height: 4 };
const FULL = { width: 10, height: 20 };
const at = (frame: number) => frameStartMs(RATE, frame);

const media: BrollMediaMap = {
  v: { kind: 'video', path: '/c/v.mp4', width: 1920, height: 1080, durationMs: 9000 },
  v2: { kind: 'video', path: '/c/v.mp4', width: 1920, height: 1080, durationMs: 9000 },
  short: { kind: 'video', path: '/c/short.mp4', width: 1920, height: 1080, durationMs: 100 },
  empty: { kind: 'video', path: '/c/empty.mp4', width: 1920, height: 1080, durationMs: 100 },
  p: { kind: 'image', path: '/c/p.jpg', width: 400, height: 300 },
};

const want = (id: string, [startMs, endMs]: [number, number], extra: Partial<WantedArt> = {}) => ({
  id,
  box: BOX,
  mode: 'cover' as const,
  range: { startMs, endMs },
  ...extra,
});

function storeOf(
  wanted: WantedArt[],
  opts: { clips?: FakeBrollClips; signal?: AbortSignal; noClips?: true } = {},
) {
  const clips =
    opts.clips ?? createFakeBrollClips({ imagesPerPath: { '/c/short.mp4': 3, '/c/empty.mp4': 0 } });
  const decoder = createFakeImageDecoder();
  const released: RgbaImage[] = [];
  const deps = {
    decoder,
    release: (image: RgbaImage) => released.push(image),
    ...(opts.noClips === true ? {} : { clips }),
  };
  const req = { wanted, media, rate: RATE, ...(opts.signal ? { signal: opts.signal } : {}) };
  const store = createBrollArtStore(deps, req);
  return { store, clips, decoder, released };
}

function opened(wanted: WantedArt[], opts: Parameters<typeof storeOf>[1] = {}) {
  const made = storeOf(wanted, opts);
  if (!made.store.ok) throw new Error(made.store.error.message);
  return { ...made, store: made.store.value };
}

const red = (image: RgbaImage | undefined) => image?.data[0];

describe('BrollArtStore: clip frames', () => {
  it('opens a clip PREFETCH_MS before its range and closes it after untilMs', async () => {
    const { store, clips } = opened([want('v', [5000, 6000])]);
    await store.prepare(0);
    expect(clips.readers).toHaveLength(0);
    await store.prepare(5000 - PREFETCH_MS);
    expect(clips.readers).toHaveLength(1);
    expect(clips.readers[0]?.req).toMatchObject({ path: '/c/v.mp4', frames: 30, box: BOX });
    expect(store.get('v')).toBeUndefined();
    await store.prepare(5000);
    expect(store.get('v')).toBeDefined();
    await store.prepare(at(179));
    expect(clips.readers[0]?.closed).toBe(false);
    await store.prepare(6000);
    expect(clips.readers[0]?.closed).toBe(true);
    expect(store.get('v')).toBeUndefined();
  });

  it('get(id) at output frame k of the window returns image k', async () => {
    const { store } = opened([want('v', [1000, 2000])]);
    for (let k = 0; k < 30; k += 1) {
      expect((await store.prepare(at(30 + k))).ok).toBe(true);
      expect(red(store.get('v')?.picture.image)).toBe(k);
    }
  });

  it('skipped prepare calls still land on the right frame', async () => {
    const { store, clips } = opened([want('v', [1000, 2000])]);
    await store.prepare(at(30));
    expect(red(store.get('v')?.picture.image)).toBe(0);
    await store.prepare(at(35));
    expect(red(store.get('v')?.picture.image)).toBe(5);
    expect(clips.readers[0]?.yielded).toBe(6);
  });

  it('abort closes every open reader', async () => {
    const abort = new AbortController();
    const { store, clips } = opened([want('v', [0, 1000]), want('v2', [1000, 2000])], {
      signal: abort.signal,
    });
    await store.prepare(0);
    expect(clips.readers).toHaveLength(2);
    expect(clips.readers.every((r) => r.req.signal === abort.signal)).toBe(true);
    abort.abort();
    expect(clips.readers.map((r) => r.closed)).toEqual([true, true]);
  });

  it('close() closes every open reader (a render that fails elsewhere)', async () => {
    const { store, clips } = opened([want('v', [0, 1000]), want('v2', [1000, 2000])]);
    await store.prepare(0);
    await store.close();
    expect(clips.readers.map((r) => r.closed)).toEqual([true, true]);
  });

  it('reader that ends early holds its last image; zero images -> error BROLL_UNSUPPORTED', async () => {
    const { store } = opened([want('short', [0, 1000])]);
    await store.prepare(0);
    expect((await store.prepare(at(10))).ok).toBe(true);
    expect(red(store.get('short')?.picture.image)).toBe(2);
    const empty = opened([want('empty', [0, 1000])]);
    const failed = await empty.store.prepare(0);
    expect(!failed.ok && failed.error.code).toBe('BROLL_UNSUPPORTED');
    expect(empty.clips.readers[0]?.closed).toBe(true);
  });

  it('a clip that fails to open fails the frame that first shows it', async () => {
    const missing: BrollMediaMap = { ...media, m: { ...media.v, path: '/missing' } as never };
    const clips = createFakeBrollClips();
    const made = createBrollArtStore(
      { decoder: createFakeImageDecoder(), clips },
      { wanted: [want('m', [0, 1000])], media: missing, rate: RATE },
    );
    if (!made.ok) throw new Error(made.error.message);
    const failed = await made.value.prepare(0);
    expect(!failed.ok && failed.error.code).toBe('BROLL_FILE_NOT_FOUND');
  });

  it('same path twice with different trims opens two readers, each closed after its window', async () => {
    const { store, clips } = opened([
      want('v', [0, 1000]),
      want('v2', [2000, 3000], { trimStartMs: 5000 }),
    ]);
    for (const ms of [0, 1000, 2000]) await store.prepare(ms);
    expect(clips.readers.map((r) => r.req.trimStartMs)).toEqual([0, 5000]);
    expect(clips.readers.map((r) => r.closed)).toEqual([true, false]);
    await store.prepare(3000);
    expect(clips.readers.map((r) => r.closed)).toEqual([true, true]);
  });

  it('release is called for a finished picture and a finished clip', async () => {
    const backdrop = { size: FULL, blurPx: 4, darken: 0.4 };
    const { store, released } = opened([
      want('p', [0, 1000]),
      want('v', [0, 1000], { mode: 'contain', backdrop }),
    ]);
    await store.prepare(at(29));
    const picture = store.get('p')?.picture.image;
    const clip = store.get('v');
    await store.prepare(1000);
    expect(released).toContain(picture);
    expect(released).toContain(clip?.picture.image);
    expect(released).toContain(clip?.backdrop);
  });

  it('a full render blurs off-grid clips from the first image it draws', async () => {
    const backdrop = { size: FULL, blurPx: 4, darken: 0.4 };
    const fit = { mode: 'contain' as const, backdrop };
    const { store, decoder } = opened([
      want('v', [1010, 2000], fit),
      want('v2', [3010, 4000], fit),
    ]);
    const spy = vi.spyOn(decoder, 'blurredBackdrop');
    // As prepareBrollPasses: warm up at the earliest start, then every frame in order.
    await store.prepare(1010);
    for (let frame = 0; frame < 120; frame += 1) await store.prepare(at(frame));
    const blurred = spy.mock.calls.map(([req]) => red(req.image));
    const groups = [4, 8, 12, 16, 20, 24, 28];
    expect(blurred).toEqual([0, ...groups, 1, ...groups]);
  });

  it('a fit clip re-blurs its backdrop every CLIP_BACKDROP_EVERY clip frames', async () => {
    const backdrop = { size: FULL, blurPx: 4, darken: 0.4 };
    const { store, decoder } = opened([want('v', [0, 1000], { mode: 'contain', backdrop })]);
    const seen = new Set<RgbaImage | undefined>();
    for (let k = 0; k < 2 * CLIP_BACKDROP_EVERY; k += 1) {
      await store.prepare(at(k));
      seen.add(store.get('v')?.backdrop);
    }
    expect(CLIP_BACKDROP_EVERY).toBe(4);
    expect(decoder.backdrops).toHaveLength(2);
    expect(seen.size).toBe(2);
    expect(store.get('v')?.clip).toBe(true);
  });

  it('a video item with no clip source -> BROLL_CLIPS_MISSING before any frame', () => {
    const { store } = storeOf([want('v', [0, 1000])], { noClips: true });
    expect(!store.ok && store.error.code).toBe('BROLL_CLIPS_MISSING');
    expect(!store.ok && store.error.hint).toMatch(/wiring bug/);
  });

  it('a reader that finishes opening after abort is closed exactly once', async () => {
    const abort = new AbortController();
    const clips = createFakeBrollClips({ holdOpen: true });
    const { store } = opened([want('v', [5000, 6000])], { clips, signal: abort.signal });
    await store.prepare(5000 - PREFETCH_MS);
    abort.abort();
    clips.finishOpens();
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(clips.closeCalls).toEqual([1]);
    expect(clips.readers[0]?.yielded).toBe(0);
  });

  it('an open that throws does not leak an unhandled rejection from abort', async () => {
    const abort = new AbortController();
    const clips = createFakeBrollClips();
    const throwing = { ...clips, open: () => Promise.reject(new Error('adapter bug')) };
    const { store } = opened([want('v', [5000, 6000])], { clips: throwing, signal: abort.signal });
    await store.prepare(5000 - PREFETCH_MS);
    abort.abort();
    await expect(store.close()).resolves.toBeUndefined();
  });

  it('prepare after close on a clip never started fails with ABORTED, not a crash', async () => {
    const { store } = opened([want('v', [5000, 6000])]);
    await store.close();
    const after = await store.prepare(5000);
    expect(!after.ok && after.error.code).toBe('ABORTED');
  });

  it('prefetch starts reading the clip (first frame pulled) before its window (M1)', async () => {
    const { store, clips } = opened([want('v', [5000, 6000])]);
    await store.prepare(5000 - PREFETCH_MS);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(clips.readers[0]?.reading).toBe(true);
    expect((await store.prepare(5000)).ok).toBe(true);
    expect(red(store.get('v')?.picture.image)).toBe(0);
    await store.prepare(at(152));
    expect(red(store.get('v')?.picture.image)).toBe(2);
  });

  it('a reader whose close() rejects: close, abort and window end never reject (M3)', async () => {
    const abort = new AbortController();
    const clips = createFakeBrollClips({ closeFails: true });
    const { store } = opened([want('v', [0, 1000]), want('v2', [0, 2000])], {
      clips,
      signal: abort.signal,
    });
    await store.prepare(0);
    expect((await store.prepare(1000)).ok).toBe(true);
    abort.abort();
    await expect(store.close()).resolves.toBeUndefined();
    expect(clips.readers.map((r) => r.closed)).toEqual([true, true]);
  });

  it('a failed frame whose reader close() rejects still returns its own error (M3)', async () => {
    const clips = createFakeBrollClips({ closeFails: true, imagesPerPath: { '/c/empty.mp4': 0 } });
    const { store } = opened([want('empty', [0, 1000])], { clips });
    const failed = await store.prepare(0);
    expect(!failed.ok && failed.error.code).toBe('BROLL_UNSUPPORTED');
  });

  it('an animated clip decides hasAlpha from its first frame only (M4)', async () => {
    const gif = {
      kind: 'video',
      path: '/c/a.gif',
      width: 480,
      height: 480,
      durationMs: 1000,
      animated: true,
    } as const;
    const clips = createFakeBrollClips({ alphaAt: (index) => (index === 0 ? 128 : 255) });
    const made = createBrollArtStore(
      { decoder: createFakeImageDecoder(), clips },
      { wanted: [want('g', [0, 1000])], media: { g: gif }, rate: RATE },
    );
    if (!made.ok) throw new Error(made.error.message);
    await made.value.prepare(0);
    expect(made.value.get('g')?.picture.hasAlpha).toBe(true);
    await made.value.prepare(at(3));
    expect(made.value.get('g')?.picture.hasAlpha).toBe(true);
    const video = opened([want('v', [0, 1000])], { clips: createFakeBrollClips({ alpha: 128 }) });
    await video.store.prepare(0);
    expect(video.store.get('v')?.picture.hasAlpha).toBe(false);
  });

  it('close() removes the abort listener', async () => {
    const { signal } = new AbortController();
    const added = vi.spyOn(signal, 'addEventListener');
    const removed = vi.spyOn(signal, 'removeEventListener');
    const { store } = opened([want('v', [0, 1000])], { signal });
    await store.close();
    expect(removed).toHaveBeenCalledWith('abort', added.mock.calls[0]?.[1]);
  });
});
