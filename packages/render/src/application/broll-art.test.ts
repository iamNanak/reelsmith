import { describe, expect, it } from 'vitest';
import { createFakeImageDecoder } from '../../test/fakes/fake-image-decoder.js';
import { loadBrollArt } from './broll-art.js';

const media = {
  a: { kind: 'image', path: '/p/a.jpg', width: 4000, height: 3000 },
  b: { kind: 'image', path: '/p/a.jpg', width: 4000, height: 3000 },
  v: { kind: 'video', path: '/p/v.mp4', width: 1920, height: 1080, durationMs: 2000 },
} as const;
const FULL = { width: 1080, height: 1920 };
const CARD = { width: 864, height: 1080 };

describe('loadBrollArt', () => {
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

  it('video media -> BROLL_VIDEO_NOT_YET; no media entry -> BROLL_MEDIA_MISSING', async () => {
    const decoder = createFakeImageDecoder();
    const video = await loadBrollArt(
      { decoder },
      { wanted: [{ id: 'v', box: FULL, mode: 'cover' }], media },
    );
    const missing = await loadBrollArt(
      { decoder },
      { wanted: [{ id: 'zzz', box: FULL, mode: 'cover' }], media },
    );
    expect(!video.ok && video.error.code).toBe('BROLL_VIDEO_NOT_YET');
    expect(!missing.ok && missing.error.code).toBe('BROLL_MEDIA_MISSING');
    expect(decoder.decodes).toHaveLength(0);
  });
});
