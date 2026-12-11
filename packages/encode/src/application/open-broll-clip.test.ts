import { err, ok } from '@reelsmith/schema';
import type { FrameReading, ProcessRunner } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import type { ProbeFacts } from '../domain/probe-facts.js';
import { EncodeFailure } from './frame-stream.js';
import { openBrollClip, type BrollClipDeps, type RgbaImage } from './open-broll-clip.js';

const facts: ProbeFacts = {
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
  durationMs: 1000,
  video: {
    codec: 'h264',
    width: 4,
    height: 2,
    displayWidth: 4,
    displayHeight: 2,
    rotation: 0,
    pixFmt: 'yuv420p',
    bitDepth: 8,
    colorSpace: 'bt709',
  },
};

/** A fake ffmpeg that writes `frames` frames (byte value = index), then exits as `exit` says. */
function fakeDeps(frames: number, exit: 'clean' | 'failed'): BrollClipDeps {
  const spawnFrames = (
    _cmd: unknown,
    opts: { signal?: AbortSignal; frameBytes: number },
  ): FrameReading => {
    async function* stream() {
      for (let i = 0; i < frames && opts.signal?.aborted !== true; i += 1)
        yield await Promise.resolve(new Uint8Array(opts.frameBytes).fill(i));
    }
    const done = () => {
      if (opts.signal?.aborted === true)
        return Promise.resolve(
          err({ kind: 'aborted' as const, command: 'ffmpeg', stderrTail: '' }),
        );
      if (exit === 'failed')
        return Promise.resolve(
          err({ kind: 'exit' as const, command: 'ffmpeg', exitCode: 1, stderrTail: 'corrupt' }),
        );
      return Promise.resolve(ok({ exitCode: 0, stderrTail: '', partialBytes: 0 }));
    };
    return { frames: stream, done };
  };
  return {
    runner: { spawnFrames } as unknown as ProcessRunner,
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    probe: { probe: () => Promise.resolve(ok(facts)) },
  };
}

const request = (signal?: AbortSignal) => ({
  path: '/clips/a.mp4',
  trimStartMs: 0,
  rate: { num: 30, den: 1 },
  frames: 10,
  box: { width: 4, height: 2 },
  mode: 'cover' as const,
  loop: false,
  ...(signal === undefined ? {} : { signal }),
});

async function open(deps: BrollClipDeps, signal?: AbortSignal) {
  const opened = await openBrollClip(deps, request(signal));
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
}

describe('openBrollClip', () => {
  it('holds the last good frame when ffmpeg fails part-way', async () => {
    const clip = await open(fakeDeps(3, 'failed'));
    const images: RgbaImage[] = [];
    for await (const image of clip.frames()) images.push(image);
    expect(images).toHaveLength(10);
    expect(images.map((image) => image.data[0])).toEqual([0, 1, 2, 2, 2, 2, 2, 2, 2, 2]);
  });

  it('a failure before any frame is still BROLL_UNSUPPORTED', async () => {
    const clip = await open(fakeDeps(0, 'failed'));
    const read = async () => {
      const images: RgbaImage[] = [];
      for await (const image of clip.frames()) images.push(image);
      return images;
    };
    await expect(read()).rejects.toMatchObject({ error: { code: 'BROLL_UNSUPPORTED' } });
  });

  it('an abort mid-stream still rejects as ABORTED, with no held frames', async () => {
    const controller = new AbortController();
    const clip = await open(fakeDeps(10, 'clean'), controller.signal);
    const seen: number[] = [];
    const read = async () => {
      for await (const image of clip.frames()) {
        seen.push(image.data[0] ?? -1);
        if (seen.length === 2) controller.abort();
      }
    };
    const failure = await read().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(EncodeFailure);
    expect((failure as EncodeFailure).error.code).toBe('ABORTED');
    expect(seen.length).toBeLessThan(10);
  });

  it('frames() can be iterated once', async () => {
    const clip = await open(fakeDeps(3, 'clean'));
    clip.frames();
    expect(() => clip.frames()).toThrow('frames() can be iterated once');
  });
});
