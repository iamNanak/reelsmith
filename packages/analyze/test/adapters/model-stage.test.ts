import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { engineError, err, ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { startModelStage } from '../../src/adapters/model-stage.js';

/** Inverts each byte of 2-byte frames; fails on a frame starting with 0xEE. */
const invert = (frame: Uint8Array) =>
  Promise.resolve(
    frame[0] === 0xee
      ? err(engineError('MODEL_FAILED', 'bad frame'))
      : ok(frame.map((value) => 255 - value)),
  );

async function runThrough(chunks: number[][], signal = new AbortController().signal) {
  const stage = startModelStage({ name: 'test', frameBytes: 2, process: invert, signal });
  const out: number[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      out.push(...chunk);
      callback();
    },
  });
  const source = Readable.from(chunks.map((chunk) => Buffer.from(chunk)));
  await pipeline(source, stage.running.stdin as NodeJS.WritableStream, sink).catch(() => undefined);
  return { exit: await stage.running.done(), out, frames: stage.frames() };
}

describe('startModelStage', () => {
  it('turns whole frames out one for one, across chunk boundaries', async () => {
    const { exit, out, frames } = await runThrough([[0, 10, 20], [30]]);
    expect(exit.ok).toBe(true);
    expect(out).toEqual([255, 245, 235, 225]);
    expect(frames).toBe(2);
  });

  it('fails like a process exit with the model message', async () => {
    const { exit } = await runThrough([[1, 1, 0xee, 0]]);
    expect(!exit.ok && exit.error).toMatchObject({ kind: 'exit', stderrTail: 'bad frame' });
  });

  it('fails when the input ends in the middle of a frame', async () => {
    const { exit } = await runThrough([[1, 1, 1]]);
    expect(!exit.ok && exit.error.stderrTail).toContain('cut short');
  });

  it("settles as 'aborted' when the signal fires", async () => {
    const controller = new AbortController();
    const stage = startModelStage({
      name: 'test',
      frameBytes: 2,
      process: invert,
      signal: controller.signal,
    });
    controller.abort();
    const exit = await stage.running.done();
    expect(!exit.ok && exit.error.kind).toBe('aborted');
  });
});
