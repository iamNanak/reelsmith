import { PassThrough } from 'node:stream';
import type { Command, ProcessRunner } from '@reelsmith/platform';
import { ok, err } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createAppleVisionTextFinder } from '../../src/adapters/apple-vision-text.adapter.js';

const size = { width: 2, height: 2 };

function runnerWith(opts: { frameBytes: number; reply: string; calls: Command[] }): ProcessRunner {
  return {
    run: (cmd: Command) => {
      opts.calls.push(cmd);
      return Promise.resolve(
        ok({ exitCode: 0, stdout: new Uint8Array(opts.frameBytes), stderrTail: '' }),
      );
    },
    spawn: (cmd: Command) => {
      opts.calls.push(cmd);
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      let got = 0;
      stdin.on('data', (c: Buffer) => (got += c.length));
      stdin.on('end', () => {
        stdout.end(got === 32 ? opts.reply : '');
      });
      return {
        stdin,
        stdout,
        done: () =>
          new Promise((resolve) =>
            stdout.on('end', () => {
              resolve(ok({ exitCode: 0, stderrTail: '' }));
            }),
          ),
      };
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
}

const finder = (runner: ProcessRunner, platform = 'darwin') =>
  createAppleVisionTextFinder({ runner, ffmpeg: 'ffmpeg', helper: 'reelsmith-vision', platform });

describe('Apple Vision text finder', () => {
  it('decodes each moment at full size and pipes the frames to the helper', async () => {
    const calls: Command[] = [];
    const reply =
      '{"boxes":[{"x":0.1,"y":0.6,"w":0.5,"h":0.03,"text":"hi","confidence":1}]}\n{"boxes":[]}\n';
    const found = await finder(runnerWith({ frameBytes: 16, reply, calls })).find({
      input: '/clip.mp4',
      atMs: [1000, 2500],
      size,
    });
    expect(found?.[0]?.[0]).toMatchObject({ y: 0.6, text: 'hi' });
    expect(found?.[1]).toEqual([]);
    expect(calls[0]?.args).toEqual(expect.arrayContaining(['-ss', '1.000', 'scale=2:2', 'bgra']));
    expect(calls.at(-1)?.args).toEqual(['text', '--in-size', '2x2']);
  });

  it('cannot look off macOS, or when a frame does not decode', async () => {
    const calls: Command[] = [];
    const runner = runnerWith({ frameBytes: 16, reply: '', calls });
    expect(await finder(runner, 'linux').find({ input: 'a', atMs: [0], size })).toBeUndefined();
    expect(calls).toEqual([]);
    const short = runnerWith({ frameBytes: 3, reply: '', calls });
    expect(await finder(short).find({ input: 'a', atMs: [0], size })).toBeUndefined();
    const failing: ProcessRunner = {
      ...short,
      run: () => Promise.resolve(err({ kind: 'not-found', command: 'ffmpeg', stderrTail: '' })),
    };
    expect(await finder(failing).find({ input: 'a', atMs: [0], size })).toBeUndefined();
  });
});
