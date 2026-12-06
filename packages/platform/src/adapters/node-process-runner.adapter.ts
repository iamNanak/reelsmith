import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { Readable } from 'node:stream';
import { err, ok, type Result } from '@reelsmith/schema';
import { formatCommand } from '../domain/format-command.js';
import { createStderrCollector, type StderrCollector } from '../domain/stderr-collector.js';
import type {
  Command,
  ProcessError,
  ProcessExit,
  ProcessOutput,
  ProcessRunner,
  RunningProcess,
  RunOptions,
} from '../ports/process-runner.port.js';

/** How long a child gets to exit after SIGTERM before it is sent SIGKILL. */
const KILL_GRACE_MS = 2000;

interface AbortWatch {
  readonly aborted: () => boolean;
  readonly dispose: () => void;
}

interface ExitContext {
  readonly command: string;
  readonly stderr: StderrCollector;
  readonly abort: AbortWatch;
}

interface ExitFacts {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly spawnError?: NodeJS.ErrnoException;
}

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

function watchAbort(child: ChildProcess, signal: AbortSignal | undefined): AbortWatch {
  let aborted = false;
  let timer: NodeJS.Timeout | undefined;
  const onAbort = (): void => {
    aborted = true;
    child.kill('SIGTERM');
    timer = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS);
  };
  if (signal?.aborted === true) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  return {
    aborted: () => aborted,
    dispose: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

function toResult(facts: ExitFacts, ctx: ExitContext): Result<ProcessExit, ProcessError> {
  const stderrTail = ctx.stderr.tail();
  const base = { command: ctx.command, stderrTail };
  if (facts.spawnError !== undefined) {
    const cause = facts.spawnError.code ?? 'UNKNOWN';
    const kind = cause === 'ENOENT' ? 'not-found' : 'not-executable';
    return err({ ...base, kind, cause });
  }
  if (ctx.abort.aborted()) return err({ ...base, kind: 'aborted' });
  if (facts.signal !== null) return err({ ...base, kind: 'signal', signal: facts.signal });
  if (facts.code !== 0) return err({ ...base, kind: 'exit', exitCode: facts.code ?? -1 });
  return ok({ exitCode: 0, stderrTail });
}

function waitForExit(child: ChildProcess, ctx: ExitContext) {
  return new Promise<Result<ProcessExit, ProcessError>>((resolve) => {
    const finish = (facts: ExitFacts): void => {
      ctx.abort.dispose();
      ctx.stderr.finish();
      resolve(toResult(facts, ctx));
    };
    child.once('error', (error: NodeJS.ErrnoException) => {
      // Without a pid the program never started and 'close' may not follow.
      if (child.pid === undefined) finish({ code: null, signal: null, spawnError: error });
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
  const abort = watchAbort(child, opts.signal);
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

/** Runs programs with node:child_process: argument arrays only, no shell, all stdio piped. */
export function createNodeProcessRunner(): ProcessRunner {
  return { run: runToEnd, spawn: startProcess };
}
