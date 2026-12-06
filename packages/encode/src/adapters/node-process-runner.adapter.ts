import { spawn as spawnChild, type ChildProcess } from 'node:child_process';
import { err, ok, type Result } from '@reelsmith/schema';
import type {
  Command,
  ProcessError,
  ProcessOutput,
  ProcessRunner,
  RunningProcess,
  RunOptions,
} from '../ports/process-runner.port.js';

/*
 * TEMPORARY: a minimal ProcessRunner so encode's integration tests can run before
 * @reelsmith/platform lands. The lead swaps in platform's createNodeProcessRunner() in the
 * mcp container and deletes this file. Same contract: args array (never a shell), all
 * stdio piped, abort → SIGTERM then SIGKILL after 2 s, last 64 KB of stderr kept.
 */

const STDERR_TAIL_BYTES = 64 * 1024;
const KILL_AFTER_MS = 2000;

type Exit = Result<{ exitCode: number; stderrTail: string }, ProcessError>;

class StderrTail {
  private text = '';
  private partial = '';

  constructor(private readonly onLine?: (line: string) => void) {}

  push(chunk: Buffer): void {
    const piece = chunk.toString('utf8');
    this.text = (this.text + piece).slice(-STDERR_TAIL_BYTES);
    if (this.onLine === undefined) return;
    const lines = (this.partial + piece).split(/\r?\n|\r/);
    this.partial = lines.pop() ?? '';
    for (const line of lines) this.onLine(line);
  }

  get value(): string {
    return this.text;
  }
}

function startChild(cmd: Command, opts: RunOptions): ChildProcess {
  return spawnChild(cmd.file, [...cmd.args], {
    cwd: cmd.cwd,
    env: cmd.env === undefined ? process.env : { ...process.env, ...cmd.env },
    stdio: [opts.stdin === 'pipe' ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    shell: false,
  });
}

function spawnErrorKind(error: NodeJS.ErrnoException): ProcessError['kind'] {
  return error.code === 'EACCES' ? 'not-executable' : 'not-found';
}

function watchAbort(child: ChildProcess, signal: AbortSignal | undefined): () => boolean {
  let aborted = false;
  const onAbort = (): void => {
    aborted = true;
    child.kill('SIGTERM');
    setTimeout(() => child.kill('SIGKILL'), KILL_AFTER_MS).unref();
  };
  if (signal?.aborted === true) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  return () => aborted;
}

function waitForExit(child: ChildProcess, cmd: Command, opts: RunOptions): Promise<Exit> {
  const stderr = new StderrTail(opts.onStderrLine);
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr.push(chunk);
  });
  const wasAborted = watchAbort(child, opts.signal);
  const command = [cmd.file, ...cmd.args].join(' ');
  return new Promise<Exit>((resolve) => {
    child.once('error', (error: NodeJS.ErrnoException) => {
      resolve(err({ kind: spawnErrorKind(error), command, stderrTail: error.message }));
    });
    child.once('close', (code, signal) => {
      const stderrTail = stderr.value;
      if (wasAborted()) resolve(err({ kind: 'aborted', command, stderrTail }));
      else if (signal !== null) resolve(err({ kind: 'signal', command, signal, stderrTail }));
      else if (code !== 0)
        resolve(err({ kind: 'exit', command, exitCode: code ?? -1, stderrTail }));
      else resolve(ok({ exitCode: 0, stderrTail }));
    });
  });
}

function spawnProcess(cmd: Command, opts: RunOptions = {}): RunningProcess {
  const child = startChild(cmd, opts);
  const exit = waitForExit(child, cmd, opts);
  const stdout = child.stdout;
  if (stdout === null) throw new Error('child stdout is not piped');
  return { stdin: child.stdin, stdout, done: () => exit };
}

async function runProcess(
  cmd: Command,
  opts: RunOptions = {},
): Promise<Result<ProcessOutput, ProcessError>> {
  const running = spawnProcess(cmd, opts);
  const chunks: Buffer[] = [];
  running.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  const exit = await running.done();
  if (!exit.ok) return exit;
  return ok({ ...exit.value, stdout: new Uint8Array(Buffer.concat(chunks)) });
}

/** TEMPORARY until @reelsmith/platform: see the note at the top of this file. */
export function createNodeProcessRunner(): ProcessRunner {
  return { run: runProcess, spawn: spawnProcess };
}
