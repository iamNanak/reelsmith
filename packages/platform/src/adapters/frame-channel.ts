import type { Result } from '@reelsmith/schema';
import { createStderrCollector } from '../domain/stderr-collector.js';
import type { FrameReadExit, FrameReading, ProcessError } from '../ports/process-runner.port.js';
import { exitResult, watchAbort, type AbortWatch, type ExitFacts } from './process-exit.js';

/*
 * The main-thread half of spawnFrames. The frame pump (a worker thread) owns the child and its
 * stdout; this side orders the frames, returns credits, and owns every decision about killing
 * and classifying, through the same watchAbort/exitResult as spawn(). The pump is reached
 * through a FrameTransport so this logic is tested without threads or timing.
 */

/** Messages from the pump, in the order the pump sent them. */
export type PumpMessage =
  | { readonly type: 'spawned'; readonly pid: number }
  | { readonly type: 'stderr'; readonly chunk: Uint8Array }
  | { readonly type: 'frame'; readonly index: number; readonly buffer: ArrayBuffer }
  | ({ readonly type: 'exit'; readonly partialBytes: number } & ExitFacts);

/** Messages to the pump: one credit lets it send one more frame. */
export type PumpCommand =
  { readonly type: 'credit' } | { readonly type: 'kill'; readonly signal: NodeJS.Signals };

export interface PumpEvents {
  message(message: PumpMessage): void;
  /** The pump thread crashed or ended without reporting the child's exit. */
  failed(reason: string): void;
}

export interface FrameTransport {
  send(command: PumpCommand): void;
  /** Stops the pump thread; settles once it has gone. */
  terminate(): Promise<void>;
  /** Last resort when the pump cannot be trusted to stop the child. */
  killPid(pid: number): void;
}

export type StartPump = (events: PumpEvents) => FrameTransport;

export interface FrameChannelOptions {
  /** The command line, for error messages only. */
  readonly command: string;
  readonly signal?: AbortSignal;
  /** After an abort, how long to wait for the child's exit before killing it by pid. */
  readonly stopTimeoutMs?: number;
}

const STOP_TIMEOUT_MS = 5000;

type Outcome = Result<FrameReadExit, ProcessError>;

interface Waiter {
  resolve(frame: Uint8Array | undefined): void;
  reject(error: Error): void;
}

function deferred() {
  let resolve: (outcome: Outcome) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<Outcome>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // Nobody may ask for done() after a bug path; that must not crash the process.
  promise.catch(() => undefined);
  return { promise, resolve, reject };
}

/** Frames waiting for the consumer, and the consumer waiting for frames. */
function frameQueue() {
  const queue: Uint8Array[] = [];
  let waiter: Waiter | undefined;
  return {
    push(frame: Uint8Array): void {
      if (waiter === undefined) queue.push(frame);
      else waiter.resolve(frame);
      waiter = undefined;
    },
    take: () => queue.shift(),
    wait: () =>
      new Promise<Uint8Array | undefined>((resolve, reject) => {
        waiter = { resolve, reject };
      }),
    end(error?: Error): void {
      if (error === undefined) waiter?.resolve(undefined);
      else waiter?.reject(error);
      waiter = undefined;
    },
  };
}

/** Wires the pump's messages, the abort rules and the consumer's pulls together. */
class FrameChannel {
  readonly stop = new AbortController();
  readonly outcome = deferred();
  private readonly frames = frameQueue();
  private readonly stderr = createStderrCollector({});
  private readonly signal: AbortSignal;
  private readonly pump: FrameTransport;
  private readonly abort: AbortWatch;
  private fallback: NodeJS.Timeout | undefined;
  private pid: number | undefined;
  private expected = 0;
  private pulled = 0;
  private ended = false;
  private failure: Error | undefined;

  constructor(
    start: StartPump,
    private readonly opts: FrameChannelOptions,
  ) {
    const own = this.stop.signal;
    this.signal = opts.signal === undefined ? own : AbortSignal.any([opts.signal, own]);
    this.pump = start({
      message: (message) => {
        this.onMessage(message);
      },
      failed: (reason) => {
        this.fail(reason);
      },
    });
    this.abort = watchAbort((signal) => {
      this.send({ type: 'kill', signal });
    }, this.signal);
    if (this.signal.aborted) this.onAbort();
    else this.signal.addEventListener('abort', this.onAbort, { once: true });
  }

  /** The next frame, or undefined at the end. Asking for the following frame returns a credit. */
  async pull(): Promise<Uint8Array | undefined> {
    if (this.failure !== undefined) throw this.failure;
    if (this.pulled > 0) this.send({ type: 'credit' });
    const ready = this.frames.take();
    const frame = ready ?? (this.ended ? undefined : await this.frames.wait());
    if (frame !== undefined) this.pulled += 1;
    return frame;
  }

  private send(command: PumpCommand): void {
    if (!this.ended) this.pump.send(command);
  }

  /** After an abort the child must report its exit in time, or it is killed by pid. */
  private readonly onAbort = (): void => {
    this.fallback = setTimeout(() => {
      this.forceStop();
    }, this.opts.stopTimeoutMs ?? STOP_TIMEOUT_MS);
  };

  private onMessage(message: PumpMessage): void {
    if (this.ended) return;
    if (message.type === 'spawned') this.pid = message.pid;
    else if (message.type === 'stderr') this.stderr.push(message.chunk);
    else if (message.type === 'frame') this.onFrame(message.index, message.buffer);
    else this.finish(message, message.partialBytes);
  }

  private onFrame(index: number, buffer: ArrayBuffer): void {
    if (index !== this.expected) {
      this.fail(`frame ${String(index)} arrived, expected ${String(this.expected)}`);
      return;
    }
    this.expected += 1;
    this.frames.push(new Uint8Array(buffer));
  }

  private settle(): void {
    this.ended = true;
    this.abort.dispose();
    clearTimeout(this.fallback);
    this.signal.removeEventListener('abort', this.onAbort);
    this.stderr.finish();
  }

  /** The child has exited: only now may the pump thread go. */
  private finish(facts: ExitFacts, partialBytes: number): void {
    if (this.ended) return;
    this.settle();
    const ctx = { command: this.opts.command, stderr: this.stderr, abort: this.abort };
    const result = exitResult(facts, ctx);
    this.frames.end();
    void this.pump.terminate().finally(() => {
      this.outcome.resolve(
        result.ok ? { ok: true, value: { ...result.value, partialBytes } } : result,
      );
    });
  }

  private fail(reason: string): void {
    if (this.ended) return;
    this.settle();
    const failure = new Error(`frame reader stopped: ${reason}`);
    this.failure = failure;
    if (this.pid !== undefined) this.pump.killPid(this.pid);
    this.frames.end(failure);
    void this.pump.terminate().finally(() => {
      this.outcome.reject(failure);
    });
  }

  /** No exit reported in time after an abort: kill the child by pid, then the pump. */
  private forceStop(): void {
    if (this.pid !== undefined) this.pump.killPid(this.pid);
    this.finish({ code: null, signal: 'SIGKILL' }, 0);
  }
}

async function* iterate(channel: FrameChannel): AsyncGenerator<Uint8Array> {
  let drained = false;
  try {
    for (;;) {
      const frame = await channel.pull();
      if (frame === undefined) break;
      yield frame;
    }
    drained = true;
  } finally {
    // Leaving early (break, return or a throw in the loop) stops the child.
    if (!drained) channel.stop.abort();
  }
}

/** Opens the main-thread side of a frame pump. The pump starts at once. */
export function openFrameChannel(start: StartPump, opts: FrameChannelOptions): FrameReading {
  const channel = new FrameChannel(start, opts);
  let iterated = false;
  return {
    frames: () => {
      if (iterated) throw new Error('FrameReading.frames() can be iterated once only');
      iterated = true;
      return iterate(channel);
    },
    done: () => channel.outcome.promise,
  };
}
