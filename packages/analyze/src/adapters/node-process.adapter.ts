// TEMPORARY: a minimal stand-in for @reelsmith/platform's createNodeProcessRunner and
// findBinary. Delete once platform is on main and analyze is wired to it.
import { spawn } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { err, ok, type Result } from '@reelsmith/schema';
import type {
  Command,
  ProcessError,
  ProcessOutput,
  ProcessRunner,
  RunOptions,
} from '../ports/process.port.js';

const STDERR_TAIL_BYTES = 64 * 1024;
const KILL_AFTER_MS = 2000;

/** Runs a binary with an argument array (never a shell); all stdio is piped. */
export function createNodeProcessRunner(): ProcessRunner {
  return { run: runProcess };
}

function runProcess(
  cmd: Command,
  opts: RunOptions = {},
): Promise<Result<ProcessOutput, ProcessError>> {
  const label = [cmd.file, ...cmd.args].join(' ');
  const fail = (kind: ProcessError['kind'], extra: Partial<ProcessError> = {}) =>
    err<ProcessError>({ kind, command: label, stderrTail: '', ...extra });
  if (opts.signal?.aborted === true) {
    return Promise.resolve(fail('aborted'));
  }
  return new Promise((resolve) => {
    const child = spawn(cmd.file, [...cmd.args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout: Buffer[] = [];
    let stderr = '';
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), KILL_AFTER_MS).unref();
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_TAIL_BYTES);
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      resolve(fail(error.code === 'EACCES' ? 'not-executable' : 'not-found'));
    });
    child.on('close', (code, signal) => {
      opts.signal?.removeEventListener('abort', onAbort);
      resolve(settle({ code, signal, aborted, label, stdout: Buffer.concat(stdout), stderr }));
    });
  });
}

interface Settled {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly aborted: boolean;
  readonly label: string;
  readonly stdout: Buffer;
  readonly stderr: string;
}

function settle(s: Settled): Result<ProcessOutput, ProcessError> {
  const base = { command: s.label, stderrTail: s.stderr };
  if (s.aborted) {
    return err({ kind: 'aborted', ...base });
  }
  if (s.signal !== null) {
    return err({ kind: 'signal', signal: s.signal, ...base });
  }
  if (s.code !== 0) {
    return err({ kind: 'exit', exitCode: s.code ?? -1, ...base });
  }
  return ok({ exitCode: 0, stdout: new Uint8Array(s.stdout), stderrTail: s.stderr });
}

/** Looks for an executable on PATH, then in the usual Homebrew folders. */
export async function findBinary(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  const dirs = [...(env.PATH ?? '').split(delimiter), '/opt/homebrew/bin', '/usr/local/bin'];
  for (const dir of dirs.filter((entry) => entry !== '')) {
    const candidate = join(dir, name);
    const usable = await access(candidate, constants.X_OK).then(
      () => true,
      () => false,
    );
    if (usable) {
      return candidate;
    }
  }
  return undefined;
}
