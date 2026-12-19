import { createHash } from 'node:crypto';
import type { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { createNodeProcessRunner, findBinary, type Command } from '@reelsmith/platform';
import { spawnFrames } from '../../src/adapters/node-frame-pump.adapter.js';

/*
 * spawnFrames with real ffmpeg and the real frame-pump worker thread: the same bytes as
 * reading stdout on this thread, and no child process or worker left behind on any path.
 */

const ffmpeg = await findBinary('ffmpeg');
const runner = createNodeProcessRunner();
const WIDTH = 1080;
const HEIGHT = 1920;
const FRAME_BYTES = WIDTH * HEIGHT * 4;

function testsrc(frames: number, rate = '30', extra: readonly string[] = []): Command {
  if (ffmpeg === undefined) throw new Error('ffmpeg missing');
  const source = `testsrc2=size=${String(WIDTH)}x${String(HEIGHT)}:rate=${rate}`;
  return {
    file: ffmpeg,
    args: [
      ...['-hide_banner', '-nostdin', '-v', 'error', '-f', 'lavfi', '-i', source],
      ...['-frames:v', String(frames), ...extra],
      ...['-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'],
    ],
  };
}

const md5 = (data: Uint8Array): string => createHash('md5').update(data).digest('hex');

/** The reference: the whole stdout read on this thread, cut into frames. */
async function referenceHashes(cmd: Command): Promise<string[]> {
  const result = await runner.run(cmd);
  if (!result.ok) throw new Error(result.error.kind);
  const out = result.value.stdout;
  const hashes: string[] = [];
  for (let at = 0; at + FRAME_BYTES <= out.length; at += FRAME_BYTES)
    hashes.push(md5(out.subarray(at, at + FRAME_BYTES)));
  return hashes;
}

/** spawnFrames plus the pump's pid and a promise for its thread's exit event. */
function watched(cmd: Command, opts: { signal?: AbortSignal; frameBytes?: number } = {}) {
  let pid: number | undefined;
  let threadExit: Promise<number> | undefined;
  const observe = (worker: Worker): void => {
    threadExit = new Promise((resolve) => worker.once('exit', resolve));
    worker.on('message', (m: { type: string; pid?: number }) => {
      if (m.type === 'spawned') pid = m.pid;
    });
  };
  const reading = spawnFrames(cmd, { frameBytes: FRAME_BYTES, ...opts }, observe);
  return {
    reading,
    pid: () => pid,
    threadExit: () => threadExit ?? Promise.reject(new Error('no worker')),
  };
}

function alive(pid: number | undefined): boolean {
  if (pid === undefined) throw new Error('no pid reported');
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function hashes(frames: AsyncIterable<Uint8Array>): Promise<string[]> {
  const out: string[] = [];
  for await (const frame of frames) {
    expect(frame.length).toBe(FRAME_BYTES);
    out.push(md5(frame));
  }
  return out;
}

describe.skipIf(ffmpeg === undefined)('spawnFrames with real ffmpeg', () => {
  it('yields the same frames, in order, as reading stdout on this thread', async () => {
    const cmd = testsrc(12);
    const pump = watched(cmd);
    const got = await hashes(pump.reading.frames());
    expect(got).toEqual(await referenceHashes(cmd));
    expect(got).toHaveLength(12);
    expect(new Set(got).size).toBe(12);
    expect(await pump.reading.done()).toMatchObject({ ok: true, value: { partialBytes: 0 } });
    expect(await pump.threadExit()).toBeTypeOf('number');
    expect(alive(pump.pid())).toBe(false);
  });

  it('keeps every frame valid while the consumer holds them all', async () => {
    const cmd = testsrc(6);
    const kept: Uint8Array[] = [];
    for await (const frame of spawnFrames(cmd, { frameBytes: FRAME_BYTES, ahead: 2 }).frames())
      kept.push(frame);
    expect(kept.map(md5)).toEqual(await referenceHashes(cmd));
    expect(new Set(kept.map((f) => f.buffer)).size).toBe(6);
  });

  it('handles clips of one and two frames', async () => {
    for (const count of [1, 2]) {
      const pump = watched(testsrc(count));
      expect(await hashes(pump.reading.frames())).toHaveLength(count);
      expect((await pump.reading.done()).ok).toBe(true);
    }
  });

  it('reads a 24000/1001 source frame for frame', async () => {
    const cmd = testsrc(8, '24000/1001');
    expect(await hashes(spawnFrames(cmd, { frameBytes: FRAME_BYTES }).frames())).toEqual(
      await referenceHashes(cmd),
    );
  });

  it('aborts mid-stream: aborted, child gone, reader thread gone', async () => {
    const controller = new AbortController();
    const pump = watched(testsrc(300), { signal: controller.signal });
    let seen = 0;
    const consume = async () => {
      for await (const frame of pump.reading.frames()) {
        seen += frame.length > 0 ? 1 : 0;
        if (seen === 10) controller.abort();
      }
    };
    await consume();
    expect(await pump.reading.done()).toMatchObject({ ok: false, error: { kind: 'aborted' } });
    expect(await pump.threadExit()).toBeTypeOf('number');
    expect(alive(pump.pid())).toBe(false);
    expect(seen).toBeLessThan(300);
  });

  it('stops a longer source when the consumer leaves early', async () => {
    const pump = watched(testsrc(300));
    let seen = 0;
    for await (const frame of pump.reading.frames()) {
      seen += frame.length > 0 ? 1 : 0;
      if (seen === 5) break;
    }
    expect(await pump.reading.done()).toMatchObject({ ok: false, error: { kind: 'aborted' } });
    await pump.threadExit();
    expect(alive(pump.pid())).toBe(false);
  });

  it('reports a child killed mid-stream as a signal, with the frames before it', async () => {
    const pump = watched(testsrc(300));
    let seen = 0;
    for await (const frame of pump.reading.frames()) {
      seen += frame.length > 0 ? 1 : 0;
      if (seen === 3) process.kill(pump.pid() ?? -1, 'SIGKILL');
    }
    expect(await pump.reading.done()).toMatchObject({
      ok: false,
      error: { kind: 'signal', signal: 'SIGKILL' },
    });
    expect(seen).toBeLessThan(300);
    await pump.threadExit();
  });

  it('classifies a bad filter the same way spawn does', async () => {
    const cmd = testsrc(2, '30', ['-vf', 'no_such_filter']);
    const viaSpawn = runner.spawn(cmd);
    viaSpawn.stdout.resume();
    const expected = await viaSpawn.done();
    const pump = watched(cmd);
    expect(await hashes(pump.reading.frames())).toEqual([]);
    const got = await pump.reading.done();
    expect(got).toMatchObject({ ok: false, error: { kind: 'exit' } });
    expect(!got.ok && got.error.exitCode).toBe(!expected.ok && expected.error.exitCode);
    // The same message; only the pointer ffmpeg prints (`@ 0x…`) differs between runs.
    const tail = (r: typeof expected) =>
      r.ok ? '' : r.error.stderrTail.replace(/0x[0-9a-f]+/g, '0x');
    expect(tail(got)).toContain('No such filter');
    expect(tail(got)).toBe(tail(expected));
    await pump.threadExit();
  });

  it('reports a missing program as not-found', async () => {
    const pump = watched({ file: '/no/such/reelsmith-ffmpeg', args: [] });
    expect(await hashes(pump.reading.frames())).toEqual([]);
    expect(await pump.reading.done()).toMatchObject({
      ok: false,
      error: { kind: 'not-found', cause: 'ENOENT' },
    });
    await pump.threadExit();
  });

  it('reports output that ends mid-frame through partialBytes', async () => {
    // 2 frames of 1000 bytes do not divide into 3000-byte frames.
    const cmd = {
      file: process.execPath,
      args: ['-e', 'process.stdout.write(Buffer.alloc(2000, 7))'],
    };
    const reading = spawnFrames(cmd, { frameBytes: 3000 });
    expect(await hashes2(reading.frames())).toBe(0);
    expect(await reading.done()).toMatchObject({ ok: true, value: { partialBytes: 2000 } });
  });

  it('cuts many small frames from one chunk without running ahead of the credits', async () => {
    const cmd = {
      file: process.execPath,
      args: [
        '-e',
        'process.stdout.write(Buffer.from(Array.from({ length: 4000 }, (_, i) => i % 251)))',
      ],
    };
    const firsts: number[] = [];
    for await (const frame of spawnFrames(cmd, { frameBytes: 4, ahead: 2 }).frames())
      firsts.push(frame[0] ?? -1);
    expect(firsts).toHaveLength(1000);
    expect(firsts.every((b, i) => b === (i * 4) % 251)).toBe(true);
  });

  it('loses no bytes when the child exits while the consumer is behind', async () => {
    // Node resumes a child's stdout when the child exits (child_process flushStdio), even
    // while the pump has paused it for lack of credit; nothing may be dropped or reordered.
    const frameBytes = 9216;
    const count = 12;
    const cmd = {
      file: process.execPath,
      args: [
        '-e',
        `const b = Buffer.alloc(${String(frameBytes * count)});` +
          `for (let i = 0; i < b.length; i++) b[i] = Math.floor(i / ${String(frameBytes)});` +
          'process.stdout.write(b);',
      ],
    };
    const pump = watchedBytes(cmd, frameBytes);
    const frames = pump.reading.frames()[Symbol.asyncIterator]();
    const seen = [frameIndex(await frames.next(), frameBytes)];
    // The consumer falls behind until the child has written everything and gone.
    while (pump.pid() === undefined || alive(pump.pid())) await sleep(10);
    await sleep(50);
    for (let next = await frames.next(); next.done !== true; next = await frames.next())
      seen.push(frameIndex(next, frameBytes));
    expect(seen).toEqual(Array.from({ length: count }, (_, i) => i));
    expect(await pump.reading.done()).toMatchObject({ ok: true, value: { partialBytes: 0 } });
  });

  it('leaves nothing running after renders in a row', async () => {
    const exits: Promise<number>[] = [];
    for (let i = 0; i < 3; i += 1) {
      const pump = watched(testsrc(3));
      await hashes(pump.reading.frames());
      await pump.reading.done();
      exits.push(pump.threadExit());
      expect(alive(pump.pid())).toBe(false);
    }
    expect(await Promise.all(exits)).toHaveLength(3);
  });
});

async function hashes2(frames: AsyncIterable<Uint8Array>): Promise<number> {
  let count = 0;
  for await (const frame of frames) count += frame.length > 0 ? 1 : 0;
  return count;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A frame filled with one byte value names itself; -1 when its bytes disagree or it is missing. */
function frameIndex(next: IteratorResult<Uint8Array>, frameBytes: number): number {
  if (next.done === true) return -1;
  const frame = next.value;
  return frame[0] === frame[frameBytes - 1] ? (frame[0] ?? -1) : -1;
}

/** spawnFrames with one frame of read-ahead, reporting the child's pid. */
function watchedBytes(cmd: Command, frameBytes: number) {
  let pid: number | undefined;
  const reading = spawnFrames(cmd, { frameBytes, ahead: 1 }, (worker: Worker) => {
    worker.on('message', (m: { type: string; pid?: number }) => {
      if (m.type === 'spawned') pid = m.pid;
    });
  });
  return { reading, pid: () => pid };
}
