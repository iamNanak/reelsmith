import { canvasSize, err, ok, type Analysis, type Timeline } from '@reelsmith/schema';
import type { FrameReading, ProcessRunner } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import { firstFrameArgs } from '../domain/first-frame.js';
import { sourceFramesCommand } from '../domain/frame-mode.js';
import { frameSpans } from '../domain/frame-spans.js';
import type { ProbeFacts, VideoFacts } from '../domain/probe-facts.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { OutputFs } from '../ports/output-fs.port.js';
import { EncodeFailure } from './frame-stream.js';
import {
  openSourceFrames,
  type RgbaFrame,
  type SourceFramesRequest,
} from './open-source-frames.js';
import type { ReelDeps } from './output-checks.js';
import { createSourceMemo } from './source-memo.js';

/*
 * frames(only): a draft window of a 20 s clip on a 30 fps grid (600 frames). The fake ffmpeg
 * writes `emit` frames; with `hang` it then keeps running without writing (a real ffmpeg
 * decoding on to the end of the file) until it is stopped.
 */

const rate = { num: 30, den: 1 };
const SOURCE = '/c.mp4';
const MASK = '/work/a1/person-mask.mkv';
const TRACK = '/work/a1/face-track.json';
const analysis = {
  media: { path: SOURCE, frameRate: rate, sha256: 'a'.repeat(64) },
  masks: { person: 'unavailable' },
} as unknown as Analysis;
const masked = { ...analysis, masks: { person: 'ready' } } as unknown as Analysis;
const timeline: Timeline = {
  durationMs: 20_000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 20_000, outputStartMs: 0 }],
  words: [],
};
const video: VideoFacts = {
  codec: 'h264',
  width: 1920,
  height: 1080,
  displayWidth: 1920,
  displayHeight: 1080,
  rotation: 0,
  pixFmt: 'yuv420p',
  bitDepth: 8,
  colorSpace: 'bt709',
  durationMs: 20_000,
};
const source: ProbeFacts = { formatName: 'mov,mp4', durationMs: 20_000, video };
const maskFacts: ProbeFacts = {
  formatName: 'matroska,webm',
  durationMs: 20_000,
  video: { ...video, codec: 'ffv1', pixFmt: 'gray', width: 960, height: 540 },
};
/** The face walks from the left third to the right third over the clip. */
const track = {
  version: 1,
  samples: Array.from({ length: 200 }, (_, k) => ({
    atMs: k * 100,
    box: { x: 0.1 + (0.6 * k) / 200, y: 0.3, w: 0.1, h: 0.2 },
  })),
};
const firstFrameJson = (frameSec: string): string =>
  `{"frames":[{"best_effort_timestamp_time":"${frameSec}"}],"format":{"start_time":"0.000000"}}`;

interface Fake {
  readonly emit: number;
  readonly hang?: boolean;
  readonly facts?: ProbeFacts;
  /** ffprobe's first-frame JSON per path; default: the video starts with the file. */
  readonly firstFrames?: Readonly<Record<string, string>>;
  readonly memo?: ReturnType<typeof createSourceMemo>;
}

interface Spawned {
  readonly args: readonly string[];
  readonly signal: AbortSignal | undefined;
}

const untilAborted = (signal: AbortSignal | undefined) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted === true) resolve();
    signal?.addEventListener(
      'abort',
      () => {
        resolve();
      },
      { once: true },
    );
  });

function fakeSpawn(fake: Fake, spawned: Spawned[]) {
  return (cmd: { args: readonly string[] }, opts: { signal?: AbortSignal }): FrameReading => {
    spawned.push({ args: cmd.args, signal: opts.signal });
    const stopped = untilAborted(opts.signal);
    async function* frames() {
      for (let i = 0; i < fake.emit && opts.signal?.aborted !== true; i += 1)
        yield await Promise.resolve(new Uint8Array(4).fill(i));
      if (fake.hang === true) await stopped;
    }
    const done = async () => {
      if (fake.hang === true) await stopped;
      return opts.signal?.aborted === true
        ? err({ kind: 'aborted' as const, command: 'ffmpeg', stderrTail: '' })
        : ok({ exitCode: 0, stderrTail: '', partialBytes: 0 });
    };
    return { frames, done };
  };
}

function fakeDeps(fake: Fake) {
  const spawned: Spawned[] = [];
  const ffprobes: (readonly string[])[] = [];
  const probes: string[] = [];
  const run = (cmd: { file: string; args: readonly string[] }) => {
    const json = cmd.file === 'ffprobe' ? fake.firstFrames?.[cmd.args.at(-1) ?? ''] : '';
    if (cmd.file === 'ffprobe') ffprobes.push(cmd.args);
    const stdout = new TextEncoder().encode(json ?? firstFrameJson('0.000000'));
    return Promise.resolve(ok({ exitCode: 0, stdout, stderrTail: '' }));
  };
  const probe = (path: string) => {
    probes.push(path);
    return Promise.resolve(ok(path === MASK ? maskFacts : (fake.facts ?? source)));
  };
  const deps: ReelDeps = {
    runner: { spawnFrames: fakeSpawn(fake, spawned), run } as unknown as ProcessRunner,
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    probe: { probe },
    fs: {} as OutputFs,
    assets: {} as AssetLibrary,
    faceTracks: { read: () => Promise.resolve(ok(track)) },
    ...(fake.memo === undefined ? {} : { memo: fake.memo }),
  };
  return { deps, spawned, ffprobes, probes };
}

function open(deps: ReelDeps, req: Partial<SourceFramesRequest> = {}) {
  const opened = openSourceFrames(deps, { analysis, timeline, ...req });
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
}

async function collect(frames: AsyncIterable<RgbaFrame>): Promise<RgbaFrame[]> {
  const got: RgbaFrame[] = [];
  for await (const frame of frames) got.push(frame);
  return got;
}

const seekOf = (args: readonly string[], path: string): string | undefined =>
  args[args.indexOf(path) - 4];

describe('openSourceFrames frames(only)', () => {
  it('frames(only) yields only.length frames, each with its absolute crop', async () => {
    const { deps } = fakeDeps({ emit: 2, hang: true });
    const source = open(deps, { faceTrackPath: TRACK });
    const crops = await source.crops();
    const frames = await collect(source.frames([280, 282]));
    expect(frames).toHaveLength(2);
    expect(frames.map((f) => f.crop)).toEqual([crops?.[280], crops?.[282]]);
    expect(crops?.[280]).not.toEqual(crops?.[0]);
  });

  it('stops ffmpeg once the last chosen frame arrived, with no error', async () => {
    const { deps, spawned } = fakeDeps({ emit: 3, hang: true });
    const frames = await collect(open(deps).frames([10, 20, 30]));
    expect(frames.map((f) => f.data[0])).toEqual([0, 1, 2]);
    expect(spawned[0]?.signal?.aborted).toBe(true);
  });

  it('frames(only) runs ffprobe for the grid offset once per source', async () => {
    const { deps, ffprobes } = fakeDeps({ emit: 2, hang: true });
    const source = open(deps);
    await collect(source.frames([280, 282]));
    await collect(source.frames([300, 302]));
    expect(ffprobes).toEqual([firstFrameArgs(SOURCE)]);
  });

  it('shares the probe, the colour and the offset between sources through deps.memo', async () => {
    const memo = createSourceMemo();
    const { deps, ffprobes, probes } = fakeDeps({ emit: 2, hang: true, memo });
    await collect(open(deps).frames([280, 282]));
    await collect(open(deps).frames([300, 302]));
    expect(ffprobes).toHaveLength(1);
    expect(probes.filter((path) => path === SOURCE)).toHaveLength(1);
  });

  it("frames() without only spawns exactly today's args, and no ffprobe", async () => {
    const { deps, spawned, ffprobes } = fakeDeps({ emit: 1, hang: true });
    const source = open(deps);
    for await (const frame of source.frames()) if (frame.data.length > 0) break;
    const expected = sourceFramesCommand({
      sourcePath: SOURCE,
      video,
      plan: frameSpans(timeline.segments, { rate, sampleRate: SAMPLE_RATE }),
      rate,
      size: canvasSize('9:16'),
      holdFrames: 0,
    }).args;
    expect(spawned[0]?.args).toEqual(expected);
    expect(ffprobes).toEqual([]);
  });

  it('seeks the clip and the mask each by its own first-frame offset', async () => {
    const firstFrames = { [SOURCE]: firstFrameJson('1.000000'), [MASK]: firstFrameJson('0') };
    const { deps, spawned, ffprobes } = fakeDeps({ emit: 2, hang: true, firstFrames });
    await collect(open(deps, { analysis: masked, maskPath: MASK }).frames([300, 302]));
    const args = spawned[0]?.args ?? [];
    expect(ffprobes).toEqual([firstFrameArgs(SOURCE), firstFrameArgs(MASK)]);
    expect(seekOf(args, SOURCE)).toBe((330 / 30 - 0.5).toFixed(6));
    expect(seekOf(args, MASK)).toBe((300 / 30 - 0.5).toFixed(6));
  });

  it('clamps the seek inside the clip for a window in the held tail', async () => {
    const short = { ...source, video: { ...video, durationMs: 19_000 } };
    const { deps, spawned } = fakeDeps({ emit: 2, hang: true, facts: short });
    await collect(open(deps).frames([590, 592]));
    const args = spawned[0]?.args ?? [];
    expect(args.join(' ')).toContain('tpad=stop_mode=clone:stop=32');
    expect(seekOf(args, SOURCE)).toBe((569 / 30 - 0.5).toFixed(6));
  });

  it('repeats the last frame when the window comes one frame short', async () => {
    const { deps } = fakeDeps({ emit: 2 });
    const frames = await collect(open(deps).frames([10, 11, 12]));
    expect(frames.map((f) => f.data[0])).toEqual([0, 1, 1]);
  });

  it('reports a window that comes two frames short as INPUT_CORRUPT', async () => {
    const { deps } = fakeDeps({ emit: 1 });
    const failure = await collect(open(deps).frames([10, 11, 12])).catch((e: unknown) => e);
    expect((failure as EncodeFailure).error.code).toBe('INPUT_CORRUPT');
  });

  it('only not ascending is an INTERNAL error', async () => {
    for (const only of [[5, 3], [], [3, 600], [-1]]) {
      const { deps, spawned } = fakeDeps({ emit: 2, hang: true });
      const failure = await collect(open(deps).frames(only)).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(EncodeFailure);
      expect((failure as EncodeFailure).error.code).toBe('INTERNAL');
      expect(spawned).toEqual([]);
    }
  });
});
