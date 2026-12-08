import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { formatCommand } from '../domain/format-command.js';
import type { Command, FrameReading, FrameReadOptions } from '../ports/process-runner.port.js';
import { openFrameChannel, type PumpMessage, type StartPump } from './frame-channel.js';
import type { PumpJob } from './frame-pump.worker.js';

/** Frames the pump may run ahead of the consumer when the caller does not say. */
const DEFAULT_AHEAD = 4;

// .ts when tests run the sources, .js from dist: the worker sits next to this file either way.
const WORKER_URL = new URL(
  `./frame-pump.worker${extname(fileURLToPath(import.meta.url))}`,
  import.meta.url,
);

function pumpJob(cmd: Command, opts: FrameReadOptions): PumpJob {
  const ahead = opts.ahead ?? DEFAULT_AHEAD;
  if (!Number.isInteger(opts.frameBytes) || opts.frameBytes <= 0)
    throw new RangeError(`frameBytes must be a positive integer, not ${String(opts.frameBytes)}`);
  if (!Number.isInteger(ahead) || ahead < 1)
    throw new RangeError(`ahead must be at least 1, not ${String(ahead)}`);
  return {
    file: cmd.file,
    args: [...cmd.args],
    ...(cmd.cwd === undefined ? {} : { cwd: cmd.cwd }),
    ...(cmd.env === undefined ? {} : { env: cmd.env }),
    frameBytes: opts.frameBytes,
    ahead,
  };
}

function killPid(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Already gone (ESRCH): nothing to stop.
  }
}

function workerPump(job: PumpJob, observe?: (worker: Worker) => void): StartPump {
  return (events) => {
    const worker = new Worker(WORKER_URL, { workerData: job });
    observe?.(worker);
    worker.on('message', (message: PumpMessage) => {
      events.message(message);
    });
    worker.on('error', (error) => {
      events.failed(error.message);
    });
    worker.on('exit', (code) => {
      events.failed(`the reader thread exited (code ${String(code)})`);
    });
    return {
      send: (command) => {
        worker.postMessage(command);
      },
      terminate: async () => {
        await worker.terminate();
      },
      killPid,
    };
  };
}

/**
 * Runs `cmd` with its stdout read on a worker thread and cut into `frameBytes` frames
 * (ProcessRunner.spawnFrames). `observe` sees the worker; tests use it to check it exits.
 */
export function spawnFrames(
  cmd: Command,
  opts: FrameReadOptions,
  observe?: (worker: Worker) => void,
): FrameReading {
  const start = workerPump(pumpJob(cmd, opts), observe);
  const command = formatCommand(cmd.file, cmd.args);
  return openFrameChannel(
    start,
    opts.signal === undefined ? { command } : { command, signal: opts.signal },
  );
}
