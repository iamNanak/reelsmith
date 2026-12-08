import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { Readable } from 'node:stream';
import { err, ok, type Result } from '@reelsmith/schema';
import { formatCommand } from '../domain/format-command.js';
import { createStderrCollector } from '../domain/stderr-collector.js';
import type {
  Command,
  ProcessError,
  ProcessExit,
  ProcessOutput,
  ProcessRunner,
  RunningProcess,
  RunOptions,
} from '../ports/process-runner.port.js';
import { spawnFrames } from './node-frame-pump.adapter.js';
import { exitResult, watchAbort, type ExitContext, type ExitFacts } from './process-exit.js';

function spawnOptions(cmd: Command, opts: RunOptions): SpawnOptions {
  const options: SpawnOptions = {
    stdio: [opts.stdin ?? 'ignore', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
  };
  if (cmd.cwd !== undefined) options.cwd = cmd.cwd;
  if (cmd.env !== undefined) options.env = cmd.env;
  return options;
}

function waitForExit(child: ChildProcess, ctx: ExitContext) {
  return new Promise<Result<ProcessExit, ProcessError>>((resolve) => {
    const finish = (facts: ExitFacts): void => {
      ctx.abort.dispose();
      ctx.stderr.finish();
      resolve(exitResult(facts, ctx));
    };
    child.once('error', (error: NodeJS.ErrnoException) => {
      // Without a pid the program never started and 'close' may not follow.
      if (child.pid === undefined)
        finish({ code: null, signal: null, spawnErrorCode: error.code ?? 'UNKNOWN' });
    });
    child.once('close', (code: number | null, signal: NodeJS.Signals | null) => {
      if (child.pid !== undefined) finish({ code, signal });
    });
  });
}

function startProcess(cmd: Command, opts: RunOptions = {}): RunningProcess {
  const onLine = opts.onStderrLine;
  const stderr = createStderrCollector(onLine === undefined ? {} : { onLine });
  const child = nodeSpawn(cmd.file, [...cmd.args], spawnOptions(cmd, opts));
  // A child that exits early makes our next stdin write fail with EPIPE. That is reported
  // through done(); without this listener it would crash the whole server.
  child.stdin?.on('error', () => undefined);
  child.stderr?.on('data', (chunk: Uint8Array) => {
    stderr.push(chunk);
  });
  const abort = watchAbort((signal) => {
    child.kill(signal);
  }, opts.signal);
  const finished = waitForExit(child, {
    command: formatCommand(cmd.file, cmd.args),
    stderr,
    abort,
  });
  return {
    stdin: child.stdin,
    stdout: child.stdout ?? Readable.from([]),
    done: () => finished,
  };
}

async function runToEnd(
  cmd: Command,
  opts: RunOptions = {},
): Promise<Result<ProcessOutput, ProcessError>> {
  if (opts.signal?.aborted === true) {
    return err({ kind: 'aborted', command: formatCommand(cmd.file, cmd.args), stderrTail: '' });
  }
  const proc = startProcess(cmd, opts);
  proc.stdin?.end();
  const chunks: Uint8Array[] = [];
  proc.stdout.on('data', (chunk: Uint8Array) => chunks.push(chunk));
  const result = await proc.done();
  if (!result.ok) return result;
  return ok({ ...result.value, stdout: Buffer.concat(chunks) });
}

/**
 * Runs programs with node:child_process: argument arrays only, no shell, all stdio piped.
 * spawnFrames reads the child's stdout on a worker thread (node-frame-pump.adapter.ts).
 */
export function createNodeProcessRunner(): ProcessRunner {
  return {
    run: runToEnd,
    spawn: startProcess,
    spawnFrames: (cmd, opts) => spawnFrames(cmd, opts),
  };
}
