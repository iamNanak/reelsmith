import { Transform, type TransformCallback } from 'node:stream';
import type { ProcessError, ProcessExit, RunningProcess } from '@reelsmith/platform';
import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { createFrameChunker } from '../domain/frame-chunker.js';

export interface ModelStageSpec {
  /** Shown as the "command" in errors. */
  readonly name: string;
  /** Size of one input frame in bytes. */
  readonly frameBytes: number;
  /** Turns one input frame into one output frame (e.g. RGB in, gray mask out). */
  readonly process: (frame: Uint8Array) => Promise<Result<Uint8Array, EngineError>>;
  readonly signal: AbortSignal;
}

export interface ModelStage {
  /** Behaves like a child process in a mask pipeline: frames in on stdin, out on stdout. */
  readonly running: RunningProcess;
  /** Frames turned out so far. */
  readonly frames: () => number;
}

/**
 * The middle of a mask pipeline, run in this process instead of a helper binary: whole frames
 * go through the model one at a time, with stream back-pressure on both sides. A model error
 * or a partial last frame settles `done()` as an exit failure; an abort settles it 'aborted'.
 */
export function startModelStage(spec: ModelStageSpec): ModelStage {
  const chunker = createFrameChunker(spec.frameBytes);
  let frames = 0;
  let failure: string | undefined;
  const fail = (message: string, callback: TransformCallback) => {
    failure = message;
    callback(new Error(message));
  };
  const handle = async (
    chunk: Uint8Array,
    push: (out: Uint8Array) => void,
  ): Promise<string | undefined> => {
    for (const frame of chunker.push(chunk)) {
      const out = await spec.process(frame);
      if (!out.ok) return out.error.message;
      push(out.value);
      frames += 1;
    }
    return undefined;
  };
  const stream = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      void handle(chunk, (out) => this.push(out)).then((problem) => {
        if (problem === undefined) callback();
        else fail(problem, callback);
      });
    },
    flush(callback) {
      if (chunker.pending() > 0) fail('The last frame was cut short.', callback);
      else callback();
    },
  });
  const done = settle({ stream, name: spec.name, signal: spec.signal, failure: () => failure });
  return { running: { stdin: stream, stdout: stream, done: () => done }, frames: () => frames };
}

interface SettleInput {
  readonly stream: Transform;
  readonly name: string;
  readonly signal: AbortSignal;
  readonly failure: () => string | undefined;
}

function settle({
  stream,
  name,
  signal,
  failure,
}: SettleInput): Promise<Result<ProcessExit, ProcessError>> {
  const stop = () => stream.destroy();
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
  stream.on('error', () => undefined);
  return new Promise((resolve) => {
    stream.once('close', () => {
      signal.removeEventListener('abort', stop);
      const problem = failure();
      if (problem !== undefined) {
        resolve(err({ kind: 'exit', command: name, exitCode: 1, stderrTail: problem }));
      } else if (signal.aborted || !stream.readableEnded) {
        resolve(err({ kind: 'aborted', command: name, stderrTail: '' }));
      } else {
        resolve(ok({ exitCode: 0, stderrTail: '' }));
      }
    });
  });
}
