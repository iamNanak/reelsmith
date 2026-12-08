import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { ProbeFacts } from '../domain/probe-facts.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { Command, ProcessError, ProcessRunner } from '../ports/process-runner.port.js';
import { makeShareCopy } from './encode-share-copy.js';
import type { EncoderDeps } from './output-checks.js';

const REEL = '/r/take1.mp4';
const SHARE = '/r/take1 share.mp4';
const PART = `${SHARE}.part`;

/** A 45 s, 30 fps reel (1350 frames) of `sizeBytes`. */
function reel(sizeBytes: number | undefined, frameCount = 1350): ProbeFacts {
  const ms = (frameCount * 1000) / 30;
  return {
    formatName: 'mov,mp4',
    durationMs: ms,
    ...(sizeBytes === undefined ? {} : { sizeBytes }),
    video: {
      codec: 'h264',
      width: 1080,
      height: 1920,
      displayWidth: 1080,
      displayHeight: 1920,
      rotation: 0,
      pixFmt: 'yuv420p',
      bitDepth: 8,
      avgFrameRate: { num: 30, den: 1 },
      frameCount,
      durationMs: ms,
    },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, durationMs: ms },
  };
}

interface FakeOptions {
  readonly main: Result<ProbeFacts, EngineError>;
  /** What ffprobe says about the .part after each ffmpeg run, in order. */
  readonly parts?: readonly Result<ProbeFacts, EngineError>[];
  readonly ffmpegError?: ProcessError;
  readonly signal?: AbortSignal;
}

function fake(opts: FakeOptions) {
  const ffmpegArgs: string[][] = [];
  const fsCalls: string[] = [];
  const parts = [...(opts.parts ?? [])];
  const runner: ProcessRunner = {
    run: (cmd: Command) => {
      ffmpegArgs.push([...cmd.args]);
      if (opts.ffmpegError !== undefined) return Promise.resolve(err(opts.ffmpegError));
      return Promise.resolve(ok({ exitCode: 0, stdout: new Uint8Array(), stderrTail: '' }));
    },
    spawn: () => {
      throw new Error('not used');
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
  const deps: EncoderDeps = {
    runner,
    ffmpegPath: '/bin/ffmpeg',
    ffprobePath: '/bin/ffprobe',
    probe: {
      probe: (path) => {
        if (path === REEL) return Promise.resolve(opts.main);
        if (path === PART) {
          return Promise.resolve(parts.shift() ?? err(engineError('CLIP_NOT_FOUND', path)));
        }
        return Promise.resolve(err(engineError('CLIP_NOT_FOUND', path)));
      },
    },
    fs: {
      rename: (from, to) => Promise.resolve(void fsCalls.push(`rename ${from} → ${to}`)),
      remove: (path) => Promise.resolve(void fsCalls.push(`remove ${path}`)),
      freeBytes: () => Promise.resolve(1e12),
    },
    assets: {} as AssetLibrary,
    encoders: { video: 'h264_videotoolbox', audio: 'aac_at' },
  };
  const req = { reelPath: REEL, sharePath: SHARE, ...(opts.signal ? { signal: opts.signal } : {}) };
  return { deps, req, ffmpegArgs, fsCalls };
}

const bitrate = (args: readonly string[] | undefined) => args?.[args.indexOf('-b:v') + 1];

describe('makeShareCopy', () => {
  it('makes nothing when the reel is already 28 MB or less', async () => {
    const f = fake({ main: ok(reel(28_000_000)) });
    expect(await makeShareCopy(f.deps, f.req)).toEqual(
      ok({ kind: 'not-needed', sizeBytes: 28_000_000 }),
    );
    expect(f.ffmpegArgs).toEqual([]);
    expect(f.fsCalls).toEqual([]);
  });

  it('encodes, checks and renames a copy under the limit for a bigger reel', async () => {
    const f = fake({ main: ok(reel(28_000_001)), parts: [ok(reel(26_900_000))] });
    const result = await makeShareCopy(f.deps, f.req);
    expect(result).toEqual(
      ok({ kind: 'made', path: SHARE, sizeBytes: 26_900_000, videoKbps: 4688 }),
    );
    expect(f.ffmpegArgs).toHaveLength(1);
    expect(f.ffmpegArgs[0]?.at(-1)).toBe(PART);
    expect(f.fsCalls).toEqual([`rename ${PART} → ${SHARE}`]);
  });

  it('tries once more at a lower bitrate when the encoder overshoots', async () => {
    const f = fake({
      main: ok(reel(56_000_000)),
      parts: [ok(reel(30_000_000)), ok(reel(25_500_000))],
    });
    const result = await makeShareCopy(f.deps, f.req);
    expect(result).toMatchObject({ ok: true, value: { kind: 'made', videoKbps: 4082 } });
    expect(f.ffmpegArgs.map(bitrate)).toEqual(['4688k', '4082k']);
    expect(f.fsCalls).toEqual([`rename ${PART} → ${SHARE}`]);
  });

  it('gives up with SHARE_COPY_TOO_BIG when the second try is still too big', async () => {
    const f = fake({
      main: ok(reel(56_000_000)),
      parts: [ok(reel(30_000_000)), ok(reel(28_500_000))],
    });
    const result = await makeShareCopy(f.deps, f.req);
    expect(result).toMatchObject({
      ok: true,
      value: { kind: 'skipped', warning: { code: 'SHARE_COPY_TOO_BIG' } },
    });
    expect(f.fsCalls).toEqual([`remove ${PART}`]);
  });

  it('skips very long reels with SHARE_COPY_TOO_LONG before encoding', async () => {
    const f = fake({ main: ok(reel(400_000_000, 30 * 600)) });
    const result = await makeShareCopy(f.deps, f.req);
    expect(result).toMatchObject({
      ok: true,
      value: { kind: 'skipped', warning: { code: 'SHARE_COPY_TOO_LONG' } },
    });
    expect(f.ffmpegArgs).toEqual([]);
  });

  it('turns an ffmpeg failure into SHARE_COPY_FAILED and removes the part', async () => {
    const f = fake({
      main: ok(reel(40_000_000)),
      ffmpegError: { kind: 'exit', command: 'ffmpeg', exitCode: 1, stderrTail: 'No space left' },
    });
    const result = await makeShareCopy(f.deps, f.req);
    expect(result).toMatchObject({
      ok: true,
      value: { kind: 'skipped', warning: { code: 'SHARE_COPY_FAILED' } },
    });
    expect(f.fsCalls).toEqual([`remove ${PART}`]);
  });

  it('fails the copy, not the render, when the part loses frames', async () => {
    const f = fake({ main: ok(reel(40_000_000)), parts: [ok(reel(20_000_000, 1200))] });
    const result = await makeShareCopy(f.deps, f.req);
    expect(result.ok && result.value.kind).toBe('skipped');
    expect(f.fsCalls).toEqual([`remove ${PART}`]);
  });

  it('cannot judge a reel whose size or video it cannot read', async () => {
    for (const main of [ok(reel(undefined)), err(engineError('INPUT_CORRUPT', 'bad'))]) {
      const f = fake({ main });
      const result = await makeShareCopy(f.deps, f.req);
      expect(result).toMatchObject({
        ok: true,
        value: { kind: 'skipped', warning: { code: 'SHARE_COPY_FAILED' } },
      });
    }
  });

  it('answers ABORTED when cancelled, and leaves no part behind', async () => {
    const stop = new AbortController();
    stop.abort();
    const f = fake({
      main: ok(reel(40_000_000)),
      ffmpegError: { kind: 'aborted', command: 'ffmpeg', stderrTail: '' },
      signal: stop.signal,
    });
    const result = await makeShareCopy(f.deps, f.req);
    expect(result.ok ? undefined : result.error.code).toBe('ABORTED');
    expect(f.fsCalls).toEqual([`remove ${PART}`]);
  });
});
