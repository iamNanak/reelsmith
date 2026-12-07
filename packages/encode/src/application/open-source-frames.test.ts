import { canvasSize, err, ok, type Analysis, type Timeline } from '@reelsmith/schema';
import type { ProcessRunner, RunningProcess } from '@reelsmith/platform';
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

/** A runner whose child prints `frames` frames and, like the real one, says 'aborted' after an abort. */
function fakeDeps(frames: number, facts: ProbeFacts = source) {
  const commands: (readonly string[])[] = [];
  const spawn = (cmd: { args: readonly string[] }, opts?: { signal?: AbortSignal }) => {
    commands.push(cmd.args);
    async function* stdout() {
      for (let i = 0; i < frames; i += 1) yield await Promise.resolve(new Uint8Array(FRAME_BYTES));
    }
    const done = () =>
      Promise.resolve(
        opts?.signal?.aborted === true
          ? err({ kind: 'aborted' as const, command: 'ffmpeg', stderrTail: '' })
          : ok({ exitCode: 0, stderrTail: '' }),
      );
    return { stdin: null, stdout: stdout(), done } as unknown as RunningProcess;
  };
  const deps: ReelDeps = {
    runner: { spawn } as unknown as ProcessRunner,
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    probe: { probe: () => Promise.resolve(ok(facts)) },
    fs: {} as OutputFs,
    assets: {} as AssetLibrary,
  };
  return { deps, commands };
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
