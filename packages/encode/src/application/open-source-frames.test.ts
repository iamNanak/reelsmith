import { canvasSize, err, ok, type Analysis, type Timeline } from '@reelsmith/schema';
import type { FrameReading, ProcessRunner } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import { rgbaFrameBytes } from '../domain/canvas.js';
import type { ProbeFacts, VideoFacts } from '../domain/probe-facts.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { OutputFs } from '../ports/output-fs.port.js';
import { EncodeFailure } from './frame-stream.js';
import { openSourceFrames } from './open-source-frames.js';
import type { ReelDeps } from './output-checks.js';

// 10 frames on a 10 fps grid; the fake ffmpeg writes `frames` frames, then exits.
const rate = { num: 10, den: 1 };
const FRAME_BYTES = rgbaFrameBytes(canvasSize('9:16'));
const analysis = {
  media: { path: '/c.webm', frameRate: rate },
  masks: { person: 'unavailable' },
} as unknown as Analysis;
const timeline: Timeline = {
  durationMs: 1000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 }],
  words: [],
};
const sourceVideo: VideoFacts = {
  codec: 'vp9',
  width: 64,
  height: 64,
  displayWidth: 64,
  displayHeight: 64,
  rotation: 0,
  pixFmt: 'yuv420p',
  bitDepth: 8,
  durationMs: 1000,
};
const source: ProbeFacts = { formatName: 'matroska,webm', durationMs: 1000, video: sourceVideo };

interface FakeChild {
  /** Frames the fake ffmpeg writes before it exits. */
  readonly frames: number;
  readonly facts?: ProbeFacts;
  /** Bytes of a last, incomplete frame. */
  readonly partialBytes?: number;
  /** How ffmpeg exits when it was not aborted. */
  readonly exit?: { kind: 'signal'; signal: string } | { kind: 'exit'; exitCode: number };
}

interface SpawnCall {
  readonly args: readonly string[];
  readonly frameBytes: number;
  readonly ahead: number | undefined;
  readonly signal: AbortSignal | undefined;
}

/**
 * A runner whose child streams `frames` frames through spawnFrames, then exits; like the real
 * one it stops at an abort and then says 'aborted'.
 */
/** Bar detection's sample run: no frames, so no bars (the graph stays exactly as before). */
const noBars = () =>
  Promise.resolve(ok({ exitCode: 0, stdout: new Uint8Array(0), stderrTail: '' }));

function fakeDeps(child: FakeChild | number, facts: ProbeFacts = source) {
  const spec = typeof child === 'number' ? { frames: child, facts } : child;
  const calls: SpawnCall[] = [];
  const commands: (readonly string[])[] = [];
  const spawnFrames = (
    cmd: { args: readonly string[] },
    opts: { signal?: AbortSignal; frameBytes: number; ahead?: number },
  ): FrameReading => {
    commands.push(cmd.args);
    calls.push({
      args: cmd.args,
      frameBytes: opts.frameBytes,
      ahead: opts.ahead,
      signal: opts.signal,
    });
    async function* frames() {
      for (let i = 0; i < spec.frames && opts.signal?.aborted !== true; i += 1)
        yield await Promise.resolve(new Uint8Array(opts.frameBytes).fill(i % 256));
    }
    const exited = () => {
      if (opts.signal?.aborted === true)
        return err({ kind: 'aborted' as const, command: 'ffmpeg', stderrTail: '' });
      if (spec.exit !== undefined) return err({ ...spec.exit, command: 'ffmpeg', stderrTail: '' });
      return ok({ exitCode: 0, stderrTail: '', partialBytes: spec.partialBytes ?? 0 });
    };
    return { frames, done: () => Promise.resolve(exited()) };
  };
  const deps: ReelDeps = {
    runner: { spawnFrames, run: noBars } as unknown as ProcessRunner,
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    probe: { probe: () => Promise.resolve(ok(spec.facts ?? source)) },
    fs: {} as OutputFs,
    assets: {} as AssetLibrary,
  };
  return { deps, commands, calls };
}

async function drain(deps: ReelDeps): Promise<number> {
  const opened = openSourceFrames(deps, { analysis, timeline });
  if (!opened.ok) throw new Error(opened.error.message);
  let count = 0;
  for await (const frame of opened.value.frames()) count += frame.data.length > 0 ? 1 : 0;
  return count;
}

describe('openSourceFrames frame count', () => {
  it('yields every planned frame when the source gives them all', async () => {
    expect(await drain(fakeDeps(10).deps)).toBe(10);
  });

  it('holds the last video frame when the video is shorter than the kept range', async () => {
    const short = { ...source, video: { ...sourceVideo, durationMs: 700 } };
    const { deps, commands } = fakeDeps(10, short);
    await drain(deps);
    expect(commands[0]?.join(' ')).toContain('tpad=stop_mode=clone:stop=5');
  });

  it('reports a source that still ends early as INPUT_CORRUPT, never ABORTED', async () => {
    const failure = await drain(fakeDeps(4).deps).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(EncodeFailure);
    expect((failure as EncodeFailure).error.code).toBe('INPUT_CORRUPT');
    expect((failure as EncodeFailure).error.message).toMatch(/6 frames early/);
  });
});

describe('openSourceFrames reads frames through spawnFrames', () => {
  it('asks for canvas-size frames, 4 ahead, and yields them in order', async () => {
    const { deps, calls } = fakeDeps(10);
    const opened = openSourceFrames(deps, { analysis, timeline });
    if (!opened.ok) throw new Error(opened.error.message);
    const firsts: number[] = [];
    for await (const frame of opened.value.frames()) firsts.push(frame.data[0] ?? -1);
    expect(firsts).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ frameBytes: FRAME_BYTES, ahead: 4 });
  });

  it('starts nothing until frames() is iterated', () => {
    const { deps, calls } = fakeDeps(10);
    const opened = openSourceFrames(deps, { analysis, timeline, signal: AbortSignal.abort() });
    if (!opened.ok) throw new Error(opened.error.message);
    opened.value.frames();
    expect(calls).toEqual([]);
  });

  it('stops ffmpeg when the consumer stops at frameCount on a longer source', async () => {
    const { deps, calls } = fakeDeps(15);
    const opened = openSourceFrames(deps, { analysis, timeline });
    if (!opened.ok) throw new Error(opened.error.message);
    let count = 0;
    for await (const frame of opened.value.frames()) {
      count += frame.data.length > 0 ? 1 : 0;
      if (count === opened.value.frameCount) break;
    }
    expect(count).toBe(10);
    expect(calls[0]?.signal?.aborted).toBe(true);
  });

  it('stops ffmpeg when the consumer throws', async () => {
    const { deps, calls } = fakeDeps(10);
    const opened = openSourceFrames(deps, { analysis, timeline });
    if (!opened.ok) throw new Error(opened.error.message);
    const consume = async () => {
      for await (const frame of opened.value.frames())
        throw new Error(`SOURCE_SIZE_MISMATCH ${String(frame.width)}`);
    };
    await expect(consume()).rejects.toThrow('SOURCE_SIZE_MISMATCH');
    expect(calls[0]?.signal?.aborted).toBe(true);
  });

  it('repeats the last frame as a fresh copy when the source ends one frame early', async () => {
    const opened = openSourceFrames(fakeDeps(9).deps, { analysis, timeline });
    if (!opened.ok) throw new Error(opened.error.message);
    const frames: Uint8Array[] = [];
    for await (const frame of opened.value.frames()) frames.push(frame.data);
    expect(frames).toHaveLength(10);
    expect(frames[9]?.[0]).toBe(8);
    expect(frames[9]?.buffer).not.toBe(frames[8]?.buffer);
  });

  it('handles one- and two-frame clips', async () => {
    for (const frames of [1, 2]) {
      const ms = frames * 100;
      const short: Timeline = {
        durationMs: ms,
        segments: [{ sourceStartMs: 0, sourceEndMs: ms, outputStartMs: 0 }],
        words: [],
      };
      const opened = openSourceFrames(fakeDeps(frames).deps, { analysis, timeline: short });
      if (!opened.ok) throw new Error(opened.error.message);
      expect(opened.value.frameCount).toBe(frames);
      let count = 0;
      for await (const frame of opened.value.frames()) count += frame.data.length > 0 ? 1 : 0;
      expect(count).toBe(frames);
    }
  });

  it('classifies an ffmpeg failure on a frame boundary', async () => {
    const deps = fakeDeps({ frames: 3, exit: { kind: 'exit', exitCode: 1 } }).deps;
    const failure = await drain(deps).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(EncodeFailure);
  });
});

describe('openSourceFrames when ffmpeg output ends mid-frame', () => {
  it('reports a clean exit mid-frame as INPUT_CORRUPT', async () => {
    const deps = fakeDeps({ frames: 10, partialBytes: 1234 }).deps;
    const failure = await drain(deps).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(EncodeFailure);
    expect((failure as EncodeFailure).error.code).toBe('INPUT_CORRUPT');
    expect((failure as EncodeFailure).error.message).toBe('The clip ended mid-frame.');
  });

  it('reports a crash mid-frame as the classified ffmpeg failure', async () => {
    const crashed = fakeDeps({
      frames: 4,
      partialBytes: 1234,
      exit: { kind: 'signal', signal: 'SIGSEGV' },
    });
    const viaCrash = await drain(crashed.deps).catch((e: unknown) => e);
    const plain = fakeDeps({ frames: 4, exit: { kind: 'signal', signal: 'SIGSEGV' } });
    const viaBoundary = await drain(plain.deps).catch((e: unknown) => e);
    expect(viaCrash).toBeInstanceOf(EncodeFailure);
    expect((viaCrash as EncodeFailure).error).toEqual((viaBoundary as EncodeFailure).error);
    expect((viaCrash as EncodeFailure).error.code).not.toBe('INPUT_CORRUPT');
  });
});

describe('openSourceFrames with auto colour', () => {
  const read = async (deps: ReelDeps) => {
    const opened = openSourceFrames(deps, { analysis, timeline, autoColour: { strength: 0.7 } });
    if (!opened.ok) throw new Error(opened.error.message);
    for await (const frame of opened.value.frames()) expect(frame.data.length).toBe(FRAME_BYTES);
  };

  it('samples the key frames first, then streams the frames', async () => {
    const { deps, calls, commands } = fakeDeps(10);
    await read(deps);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.frameBytes).toBe(64 * 64 * 3);
    expect(commands[0]).toContain('nokey');
    // These dark fake samples give no usable pixel, so the frame graph is the plain one.
    const plain = fakeDeps(10);
    await drain(plain.deps);
    expect(commands[1]).toEqual(plain.commands[0]);
  });

  it('fails as INPUT_CORRUPT when no frame could be sampled', async () => {
    const failure = await read(fakeDeps(0).deps).catch((e: unknown) => e);
    expect((failure as EncodeFailure).error.code).toBe('INPUT_CORRUPT');
  });
});
