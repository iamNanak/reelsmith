import { ok } from '@reelsmith/schema';
import type { FrameReading, ProcessRunner } from '@reelsmith/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ProbeFacts } from '../domain/probe-facts.js';
import { openClipFrames, type ClipFramesDeps } from './open-clip-frames.js';

/** A 10 s, 30 fps clip. */
const facts: ProbeFacts = {
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
  durationMs: 10_000,
  video: {
    codec: 'h264',
    width: 2,
    height: 2,
    displayWidth: 2,
    displayHeight: 2,
    rotation: 0,
    pixFmt: 'yuv420p',
    bitDepth: 8,
    colorSpace: 'bt709',
    durationMs: 10_000,
  },
};

const rate = { num: 30, den: 1 };
const req = (frameMs: number) => ({ ref: '/clips/a.mp4', frameMs, width: 2, height: 2 });

let spawns: number;
let deps: ClipFramesDeps;

beforeEach(() => {
  spawns = 0;
  const spawnFrames = (_cmd: unknown, opts: { frameBytes: number }): FrameReading => {
    spawns += 1;
    async function* stream() {
      for (let i = 0; i < 300; i += 1) yield await Promise.resolve(new Uint8Array(opts.frameBytes));
    }
    const done = () => Promise.resolve(ok({ exitCode: 0, stderrTail: '', partialBytes: 0 }));
    return { frames: stream, done };
  };
  deps = {
    runner: { spawnFrames } as unknown as ProcessRunner,
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    probe: { probe: () => Promise.resolve(ok(facts)) },
  };
});

describe('openClipFrames', () => {
  it('default re-seeks a jump of 90 frames', async () => {
    const clips = openClipFrames(deps);
    await clips.load([req(0)], rate);
    await clips.load([req(3000)], rate);
    expect(spawns).toBe(2);
    await clips.close();
  });

  it('maxSkipFrames Infinity reads forward 90 frames', async () => {
    const clips = openClipFrames(deps, undefined, { maxSkipFrames: Number.POSITIVE_INFINITY });
    await clips.load([req(0)], rate);
    await clips.load([req(3000)], rate);
    expect(spawns).toBe(1);
    await clips.close();
  });
});
