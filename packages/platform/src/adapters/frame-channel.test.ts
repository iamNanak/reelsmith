import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  openFrameChannel,
  type FrameTransport,
  type PumpCommand,
  type PumpEvents,
  type PumpMessage,
} from './frame-channel.js';

/** A pump the test drives by hand: no thread, no child, no timing. */
function fakePump() {
  const sent: PumpCommand[] = [];
  const killed: number[] = [];
  let terminated = 0;
  let events: PumpEvents | undefined;
  const start = (handlers: PumpEvents): FrameTransport => {
    events = handlers;
    return {
      send: (command) => {
        sent.push(command);
      },
      terminate: () => {
        terminated += 1;
        return Promise.resolve();
      },
      killPid: (pid) => {
        killed.push(pid);
      },
    };
  };
  const emit = (message: PumpMessage): void => {
    if (events === undefined) throw new Error('pump not started');
    events.message(message);
  };
  return {
    start,
    sent,
    killed,
    terminated: () => terminated,
    credits: () => sent.filter((c) => c.type === 'credit').length,
    kills: () => sent.filter((c) => c.type === 'kill').map((c) => c.signal),
    emit,
    fail: (reason: string) => events?.failed(reason),
    frame: (index: number, byte = index) => {
      emit({ type: 'frame', index, buffer: new Uint8Array([byte, byte]).buffer });
    },
    exit: (facts: Partial<Extract<PumpMessage, { type: 'exit' }>> = {}) => {
      emit({ type: 'exit', code: 0, signal: null, partialBytes: 0, ...facts });
    },
  };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const open = (pump: ReturnType<typeof fakePump>, signal?: AbortSignal) =>
  openFrameChannel(pump.start, {
    command: 'ffmpeg -i in.mp4',
    ...(signal === undefined ? {} : { signal }),
  });

async function collect(frames: AsyncIterable<Uint8Array>): Promise<number[]> {
  const bytes: number[] = [];
  for await (const frame of frames) bytes.push(frame[0] ?? -1);
  return bytes;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('openFrameChannel', () => {
  it('yields frames in order, then reports the exit', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.emit({ type: 'spawned', pid: 42 });
    pump.frame(0);
    pump.frame(1);
    pump.frame(2);
    pump.exit();
    expect(await collect(reading.frames())).toEqual([0, 1, 2]);
    expect(await reading.done()).toEqual({
      ok: true,
      value: { exitCode: 0, stderrTail: '', partialBytes: 0 },
    });
    expect(pump.terminated()).toBe(1);
    expect(pump.kills()).toEqual([]);
  });

  it('gives each frame its own buffer', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.frame(0, 7);
    pump.frame(1, 9);
    pump.exit();
    const frames: Uint8Array[] = [];
    for await (const frame of reading.frames()) frames.push(frame);
    expect(frames.map((f) => [...f])).toEqual([
      [7, 7],
      [9, 9],
    ]);
    expect(frames[0]?.buffer).not.toBe(frames[1]?.buffer);
  });

  it('waits for a late first frame', async () => {
    const pump = fakePump();
    const reading = open(pump);
    const result = collect(reading.frames());
    await flush();
    pump.frame(0);
    await flush();
    pump.frame(1);
    pump.exit();
    expect(await result).toEqual([0, 1]);
  });

  it('returns one credit each time the consumer asks for the following frame', async () => {
    const pump = fakePump();
    const it = open(pump).frames()[Symbol.asyncIterator]();
    pump.frame(0);
    pump.frame(1);
    await it.next();
    expect(pump.credits()).toBe(0);
    await it.next();
    expect(pump.credits()).toBe(1);
    // A consumer that stalls returns nothing, so the pump stays at most `ahead` frames ahead.
    pump.frame(2);
    pump.frame(3);
    await flush();
    expect(pump.credits()).toBe(1);
    await it.return?.();
  });

  it('stops on a frame out of order', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.emit({ type: 'spawned', pid: 42 });
    pump.frame(0);
    pump.frame(2);
    await expect(collect(reading.frames())).rejects.toThrow(/frame 2 arrived, expected 1/);
    await expect(reading.done()).rejects.toThrow(/frame reader stopped/);
    expect(pump.killed).toEqual([42]);
    expect(pump.terminated()).toBe(1);
  });

  it('carries stderr into the exit result', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.emit({ type: 'stderr', chunk: new TextEncoder().encode('bad filter\n') });
    pump.exit({ code: 1 });
    expect(await collect(reading.frames())).toEqual([]);
    expect(await reading.done()).toMatchObject({
      ok: false,
      error: { kind: 'exit', exitCode: 1, stderrTail: 'bad filter\n', command: 'ffmpeg -i in.mp4' },
    });
  });

  it('reports a missing program', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.exit({ code: null, spawnErrorCode: 'ENOENT' });
    expect(await collect(reading.frames())).toEqual([]);
    expect(await reading.done()).toMatchObject({
      ok: false,
      error: { kind: 'not-found', cause: 'ENOENT' },
    });
  });

  it('reports a crash mid-frame with its partial bytes', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.frame(0);
    pump.exit({ code: null, signal: 'SIGSEGV', partialBytes: 1234 });
    expect(await collect(reading.frames())).toEqual([0]);
    expect(await reading.done()).toMatchObject({
      ok: false,
      error: { kind: 'signal', signal: 'SIGSEGV' },
    });
  });

  it('keeps partialBytes on a clean exit mid-frame', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.exit({ partialBytes: 5 });
    expect(await collect(reading.frames())).toEqual([]);
    expect(await reading.done()).toMatchObject({ ok: true, value: { partialBytes: 5 } });
  });

  it('stops the child when the consumer leaves early, and says aborted', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.frame(0);
    pump.frame(1);
    for await (const frame of reading.frames()) if (frame[0] === 0) break;
    expect(pump.kills()).toEqual(['SIGTERM']);
    expect(pump.terminated()).toBe(0);
    pump.exit({ code: null, signal: 'SIGTERM' });
    expect(await reading.done()).toMatchObject({ ok: false, error: { kind: 'aborted' } });
    expect(pump.terminated()).toBe(1);
  });

  it('stops the child when the consumer throws', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.frame(0);
    const consume = async () => {
      for await (const frame of reading.frames()) throw new Error(`bad size ${String(frame[0])}`);
    };
    await expect(consume()).rejects.toThrow('bad size 0');
    expect(pump.kills()).toEqual(['SIGTERM']);
  });

  it('escalates to SIGKILL after 2 s, and kills by pid after 5 s with no exit', async () => {
    vi.useFakeTimers();
    const pump = fakePump();
    const controller = new AbortController();
    const reading = open(pump, controller.signal);
    pump.emit({ type: 'spawned', pid: 77 });
    controller.abort();
    expect(pump.kills()).toEqual(['SIGTERM']);
    vi.advanceTimersByTime(2000);
    expect(pump.kills()).toEqual(['SIGTERM', 'SIGKILL']);
    expect(pump.terminated()).toBe(0);
    vi.advanceTimersByTime(3000);
    expect(pump.killed).toEqual([77]);
    expect(pump.terminated()).toBe(1);
    expect(await reading.done()).toMatchObject({ ok: false, error: { kind: 'aborted' } });
  });

  it('never terminates the pump before the child has exited on an abort', async () => {
    vi.useFakeTimers();
    const pump = fakePump();
    const controller = new AbortController();
    const reading = open(pump, controller.signal);
    controller.abort();
    vi.advanceTimersByTime(4999);
    expect(pump.terminated()).toBe(0);
    pump.exit({ code: null, signal: 'SIGKILL' });
    vi.advanceTimersByTime(10_000);
    expect(await reading.done()).toMatchObject({ ok: false, error: { kind: 'aborted' } });
    expect(pump.terminated()).toBe(1);
    expect(pump.killed).toEqual([]);
  });

  it('kills at once when the signal is already aborted', async () => {
    const pump = fakePump();
    const reading = open(pump, AbortSignal.abort());
    expect(pump.kills()).toEqual(['SIGTERM']);
    pump.exit({ code: null, signal: 'SIGTERM' });
    expect(await reading.done()).toMatchObject({ ok: false, error: { kind: 'aborted' } });
  });

  it('rejects a waiting consumer when the pump thread dies, and kills the child', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.emit({ type: 'spawned', pid: 9 });
    const result = collect(reading.frames());
    await flush();
    pump.fail('worker crashed');
    await expect(result).rejects.toThrow('frame reader stopped: worker crashed');
    await expect(reading.done()).rejects.toThrow('frame reader stopped: worker crashed');
    expect(pump.killed).toEqual([9]);
    expect(pump.sent.filter((c) => c.type === 'kill')).toEqual([]);
  });

  it('ignores the pump thread ending after the exit was reported', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.exit();
    pump.fail('thread exited');
    expect(await collect(reading.frames())).toEqual([]);
    expect((await reading.done()).ok).toBe(true);
  });

  it('sends no credit once the child has exited', async () => {
    const pump = fakePump();
    const reading = open(pump);
    pump.frame(0);
    pump.frame(1);
    pump.exit();
    expect(await collect(reading.frames())).toEqual([0, 1]);
    expect(pump.credits()).toBe(0);
  });

  it('can be iterated once only', () => {
    const reading = open(fakePump());
    reading.frames();
    expect(() => reading.frames()).toThrow(/once/);
  });
});
