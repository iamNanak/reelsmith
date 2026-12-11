import { ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createEncodeBrollClips } from '../../src/adapters/real/encode-broll-clips.adapter.js';

describe('createEncodeBrollClips', () => {
  it('hands every request field to encode and returns its frames and close', async () => {
    const seen: unknown[] = [];
    let closed = 0;
    const image = { width: 2, height: 2, data: new Uint8Array(16) };
    const source = createEncodeBrollClips({
      openBrollClip: (req) => {
        seen.push(req);
        return Promise.resolve(
          ok({
            frames: async function* () {
              await Promise.resolve();
              yield image;
            },
            close: () => {
              closed += 1;
              return Promise.resolve();
            },
          }),
        );
      },
    });
    const signal = new AbortController().signal;
    const request = {
      path: '/c.mp4',
      trimStartMs: 1500,
      rate: { num: 30, den: 1 },
      frames: 12,
      box: { width: 1080, height: 1920 },
      mode: 'cover' as const,
      focus: { x: 0.2, y: 0.8 },
      loop: false,
      signal,
    };
    const opened = await source.open(request);
    expect(seen).toEqual([request]);
    if (!opened.ok) throw new Error('open failed');
    const got: unknown[] = [];
    for await (const frame of opened.value.frames()) got.push(frame);
    await opened.value.close();
    expect(got).toEqual([image]);
    expect(closed).toBe(1);
  });

  it('passes an encode error through with its code', async () => {
    const error = { code: 'BROLL_UNSUPPORTED', message: 'no' };
    const source = createEncodeBrollClips({
      openBrollClip: () => Promise.resolve({ ok: false, error } as never),
    });
    const opened = await source.open({
      path: '/c.mp4',
      trimStartMs: 0,
      rate: { num: 30, den: 1 },
      frames: 1,
      box: { width: 4, height: 4 },
      mode: 'contain',
      loop: false,
    });
    expect(opened).toEqual({ ok: false, error });
  });
});
