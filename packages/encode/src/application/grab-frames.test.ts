import { engineError, err, ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { ProbeFacts, VideoFacts } from '../domain/probe-facts.js';
import type { Command, ProcessRunner } from '../ports/process-runner.port.js';
import { grabFrames, type GrabDeps } from './grab-frames.js';

const video: VideoFacts = {
  codec: 'h264',
  width: 1920,
  height: 1080,
  displayWidth: 1920,
  displayHeight: 1080,
  rotation: 0,
  pixFmt: 'yuv420p',
  bitDepth: 8,
  avgFrameRate: { num: 10, den: 1 },
};
const facts: ProbeFacts = { formatName: 'mov,mp4', durationMs: 3000, video };

type Reply = (args: readonly string[]) => Uint8Array;

function fakeDeps(reply: Reply, probed: ProbeFacts = facts) {
  const calls: string[][] = [];
  const probes: string[] = [];
  const runner: ProcessRunner = {
    run: (cmd: Command) => {
      calls.push([...cmd.args]);
      const stdout = reply(cmd.args);
      return Promise.resolve(ok({ exitCode: 0, stdout, stderrTail: '' }));
    },
    spawn: () => {
      throw new Error('not used');
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
  const deps: GrabDeps = {
    runner,
    ffmpegPath: '/bin/ffmpeg',
    ffprobePath: '/bin/ffprobe',
    probe: {
      probe: (path) => {
        probes.push(path);
        return Promise.resolve(ok(probed));
      },
    },
  };
  return { deps, calls, probes };
}

const argAfter = (args: readonly string[], flag: string): string | undefined =>
  args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;

describe('grabFrames (fake ffmpeg)', () => {
  it('retries at lower quality until the JPEG fits in 400 KB', async () => {
    const big = (args: readonly string[]) =>
      new Uint8Array(argAfter(args, '-q:v') === '3' ? 500 * 1024 : 1000);
    const { deps, calls } = fakeDeps(big);
    const result = await grabFrames(deps, { path: '/c.mov', atMs: [100], maxSize: 512 });
    expect(result.ok && result.value[0]?.jpeg.length).toBe(1000);
    expect(calls.map((a) => argAfter(a, '-q:v'))).toEqual(['3', '5']);
  });

  it('falls back to the last frame when the seek lands past it', async () => {
    const { deps, calls } = fakeDeps((args) =>
      args.includes('-sseof') ? new Uint8Array(10) : new Uint8Array(0),
    );
    const result = await grabFrames(deps, { path: '/c.mov', atMs: [9999], maxSize: 512 });
    expect(result).toEqual({ ok: true, value: [{ atMs: 2900, jpeg: new Uint8Array(10) }] });
    expect(calls.map((a) => argAfter(a, '-ss') ?? argAfter(a, '-sseof'))).toEqual([
      '2.900',
      '-0.300',
    ]);
  });

  it('probes once and reads every still with the stream’s own matrix and range', async () => {
    const sd = { ...video, height: 360, colorSpace: 'smpte170m', colorRange: 'pc' };
    const { deps, calls, probes } = fakeDeps(
      (args) => (args.includes('-sseof') ? new Uint8Array(10) : new Uint8Array(0)),
      { ...facts, video: sd },
    );
    await grabFrames(deps, { path: '/c.mov', atMs: [0, 500, 9999], maxSize: 512 });
    expect(probes).toEqual(['/c.mov']);
    expect(calls.length).toBeGreaterThan(1);
    for (const args of calls) {
      expect(argAfter(args, '-vf')).toContain('in_color_matrix=smpte170m:in_range=pc');
    }
  });

  it('reports INPUT_CORRUPT when no frame decodes at all', async () => {
    const { deps } = fakeDeps(() => new Uint8Array(0));
    const result = await grabFrames(deps, { path: '/c.mov', atMs: [0], maxSize: 512 });
    expect(result.ok ? undefined : result.error.code).toBe('INPUT_CORRUPT');
  });

  it('returns stills in request order even when grabs finish out of order', async () => {
    const { deps } = fakeDeps((args) => new Uint8Array(Number(argAfter(args, '-ss')) * 1000));
    const atMs = [2000, 100, 1500, 700, 300, 2500];
    const result = await grabFrames(deps, { path: '/c.mov', atMs, maxSize: 512 });
    expect(result.ok && result.value.map((s) => [s.atMs, s.jpeg.length])).toEqual(
      atMs.map((t) => [t, t]),
    );
  });

  it('runs nothing for an empty list, a bad request or a clip without video', async () => {
    const { deps, calls } = fakeDeps(() => new Uint8Array(1));
    expect(await grabFrames(deps, { path: '/c.mov', atMs: [], maxSize: 512 })).toEqual(ok([]));
    const tooMany = await grabFrames(deps, { path: '/c', atMs: [...Array(9).keys()], maxSize: 64 });
    expect(tooMany.ok ? undefined : tooMany.error.code).toBe('GRAB_TOO_MANY');
    const audioOnly: ProbeFacts = { formatName: 'mov,mp4', durationMs: 3000 };
    const noVideo = fakeDeps(() => new Uint8Array(1), audioOnly);
    const result = await grabFrames(noVideo.deps, { path: '/a.m4a', atMs: [0], maxSize: 64 });
    expect(result.ok ? undefined : result.error.code).toBe('CLIP_NO_VIDEO');
    expect(calls).toEqual([]);
  });

  it('passes probe failures through and answers ABORTED for a cancelled signal', async () => {
    const { deps } = fakeDeps(() => new Uint8Array(1));
    const missing = engineError('CLIP_NOT_FOUND', 'gone');
    const probeFails = { ...deps, probe: { probe: () => Promise.resolve(err(missing)) } };
    expect(await grabFrames(probeFails, { path: '/x', atMs: [0], maxSize: 64 })).toEqual(
      err(missing),
    );
    const signal = AbortSignal.abort();
    const cancelled = await grabFrames(deps, { path: '/c', atMs: [0], maxSize: 64, signal });
    expect(cancelled.ok ? undefined : cancelled.error.code).toBe('ABORTED');
  });
});
